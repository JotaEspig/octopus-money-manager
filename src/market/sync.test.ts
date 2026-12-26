import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openTestDb, type OpenDb } from '@/db/client'
import { ensureUser, inTransaction } from '@/db/finance'
import { saveAssets, saveContracts, saveTrades } from '@/db/investments'
import { getSeries, readCdi, readFx, readIpca, readPrices, readSplits } from '@/db/market'
import type { Asset, FixedIncomeContract, Trade } from '@/investments/domain/types'
import { syncFx, syncMarketForUser } from './sync'
import { fakeMarket } from './testing'

const T = '2026-12-24T12:00:00.000Z'
const wege: Asset = { symbol: 'WEGE3', name: 'WEG', assetClass: 'br_stock', currency: 'BRL', broker: '', objective: 'growth', exchange: 'b3' }
// Cadastrado como EUA, como na planilha real: só existe em Londres.
const vuaa: Asset = { symbol: 'VUAA', name: 'Vanguard S&P 500', assetClass: 'intl_stock', currency: 'USD', broker: '', objective: 'growth', exchange: 'us' }
const selic: FixedIncomeContract = {
  symbol: 'RF-SELIC', name: 'Tesouro Selic', issuer: 'Tesouro', indexer: 'cdi', rate: 1, issueDate: '2026-12-18', maturity: '2031-03-01', dailyLiquidity: true, fgc: false, marketValue: 0, objective: 'liquidity',
}
const buy = (id: string, symbol: string, date: string, extra: Partial<Trade> = {}): Trade => ({
  id, date, kind: 'buy', symbol, quantity: 1, unitPrice: 1, currency: 'BRL', fees: 0, fxRate: 1, note: '', ...extra,
})

let conn: OpenDb
beforeEach(async () => {
  conn = await openTestDb()
  await ensureUser(conn.db, { id: 'u1', email: 'a@b.c' })
  await inTransaction(conn.db, async (t) => {
    await saveAssets(t, 'u1', [wege, vuaa], T)
    await saveContracts(t, 'u1', [selic], T)
    await saveTrades(t, 'u1', [buy('t1', 'WEGE3', '2026-12-17'), buy('t2', 'VUAA', '2026-12-17', { currency: 'USD', fxRate: 5.6 }), buy('t3', 'RF-SELIC', '2026-12-18')], T)
  })
})
afterEach(() => conn.client.close())

describe('sincronização de mercado', () => {
  it('busca preços, CDI, IPCA e câmbio desde a primeira operação', async () => {
    const { deps } = fakeMarket()
    const report = await syncMarketForUser(conn.db, 'u1', deps)

    const prices = await readPrices(conn.db, ['WEGE3@b3', 'VUAA@lse'])
    expect(prices.get('WEGE3@b3')!.at(-1)).toEqual({ date: '2026-12-23', close: 47.09 })
    expect(prices.get('VUAA@lse')!.length).toBeGreaterThan(0)
    expect((await readCdi(conn.db)).length).toBe(4)
    expect((await readIpca(conn.db)).map((r) => r.month)).toContain('2026-11')
    expect((await readFx(conn.db, 'USD')).map((r) => r.date)).toEqual(['2026-12-22', '2026-12-23', '2026-12-24'])
    expect(report.cdi).toBe(4)
  })

  it('VUAA cadastrado como EUA é achado em Londres, ligado à série certa e vira aviso', async () => {
    const { deps } = fakeMarket()
    const report = await syncMarketForUser(conn.db, 'u1', deps)
    expect(report.warnings.some((w) => w.includes('VUAA') && w.includes('VUAA.L'))).toBe(true)
    expect((await getSeries(conn.db, 'VUAA@lse'))?.providerSymbol).toBe('VUAA.L')
    const linked = await conn.client.execute("select series_key from instruments where symbol = 'VUAA'")
    expect(linked.rows[0]!.series_key).toBe('VUAA@lse')
  })

  it('rodar de novo no mesmo dia não pede preço do passado', async () => {
    await syncMarketForUser(conn.db, 'u1', fakeMarket().deps)
    const again = fakeMarket()
    await syncMarketForUser(conn.db, 'u1', again.deps)
    expect(again.calls.filter((u) => u.includes('finance.yahoo.com') || u.includes('sgs.433'))).toEqual([])
    // IPCA do mês corrente ainda não existe: também não pede de novo.
    expect(again.calls.filter((u) => u.includes('sgs.433'))).toEqual([])
  })

  it('operação retroativa anterior ao primeiro preço guardado busca o trecho antigo', async () => {
    await syncMarketForUser(conn.db, 'u1', fakeMarket().deps)
    await saveTrades(conn.db, 'u1', [buy('t9', 'WEGE3', '2026-11-03')], T)
    const later = fakeMarket()
    await syncMarketForUser(conn.db, 'u1', later.deps)
    const wegeCall = later.calls.find((u) => u.includes('WEGE3.SA'))!
    // Desde uma semana antes da operação retroativa.
    expect(Number(new URL(wegeCall).searchParams.get('period1'))).toBeLessThanOrEqual(Date.parse('2026-10-27T00:00:00Z') / 1000)
  })

  it('B3 com o Yahoo fora do ar cai para o brapi', async () => {
    const { deps, calls } = fakeMarket({ yahoo: { 'WEGE3.SA': 500 } })
    await syncMarketForUser(conn.db, 'u1', deps)
    expect(calls.some((u) => u.includes('brapi.dev/api/quote/WEGE3'))).toBe(true)
    expect((await readPrices(conn.db, ['WEGE3@b3'])).get('WEGE3@b3')!.length).toBeGreaterThan(0)
  })

  it('ativo que nenhuma fonte acha vira aviso e não derruba o resto', async () => {
    await saveAssets(conn.db, 'u1', [{ ...vuaa, symbol: 'XYZW', exchange: 'us' }], T)
    await saveTrades(conn.db, 'u1', [buy('t5', 'XYZW', '2026-12-17', { currency: 'USD' })], T)
    const report = await syncMarketForUser(conn.db, 'u1', fakeMarket().deps)
    expect(report.warnings.some((w) => w.startsWith('XYZW: nenhuma fonte'))).toBe(true)
    expect(report.prices['WEGE3@b3']).toBeGreaterThan(0)
  })

  it('desdobramento: guarda o evento e o preço real de antes dele', async () => {
    const nvda: Asset = { symbol: 'NVDA', name: 'NVIDIA', assetClass: 'intl_stock', currency: 'USD', broker: '', objective: 'growth', exchange: 'us' }
    await saveAssets(conn.db, 'u1', [nvda], T)
    await saveTrades(conn.db, 'u1', [buy('t6', 'NVDA', '2024-06-05', { currency: 'USD' })], T)
    await syncMarketForUser(conn.db, 'u1', { ...fakeMarket().deps, now: new Date('2024-06-13T22:00:00Z') })
    const prices = (await readPrices(conn.db, ['NVDA@us'])).get('NVDA@us')!
    expect(prices.find((p) => p.date === '2024-06-07')!.close).toBeGreaterThan(1000)
    expect(prices.find((p) => p.date === '2024-06-12')!.close).toBeLessThan(200)
    expect((await readSplits(conn.db, ['NVDA@us'])).get('NVDA@us')).toEqual([{ date: '2024-06-10', numerator: 10, denominator: 1 }])
  })

  it('moeda que a PTAX não publica usa o Yahoo', async () => {
    const { deps } = fakeMarket()
    const saved = await syncFx(conn.db, 'HKD', '2026-12-15', deps)
    expect(saved).toBeGreaterThan(0)
    const rows = await conn.client.execute("select distinct source from fx_rates where currency = 'HKD'")
    expect(rows.rows.map((r) => r.source)).toEqual(['yahoo'])
  })
})

describe('CDI e IPCA com aplicação retroativa', () => {
  it('busca o trecho antes do primeiro dia guardado', async () => {
    await syncMarketForUser(conn.db, 'u1', fakeMarket().deps)
    await saveTrades(conn.db, 'u1', [buy('t7', 'RF-SELIC', '2026-11-02')], T)
    const later = fakeMarket()
    await syncMarketForUser(conn.db, 'u1', later.deps)
    const cdi = later.calls.filter((u) => u.includes('sgs.12/'))
    expect(cdi.some((u) => u.includes('dataInicial=02/11/2026') && u.includes('dataFinal=17/12/2026'))).toBe(true)
    // O IPCA gravado já começa em agosto (a resposta traz desde lá): novembro está coberto, nada a buscar.
    expect(later.calls.filter((u) => u.includes('sgs.433/'))).toEqual([])
  })
})
