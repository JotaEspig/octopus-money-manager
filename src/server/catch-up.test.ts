import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openTestDb, type OpenDb } from '@/db/client'
import { ensureUser, inTransaction, readFinance, saveAccounts, saveCategories, saveRecurrences } from '@/db/finance'
import { markHistoryDirty, readHistory, readJob } from '@/db/history'
import { saveAssets, saveContracts, saveTrades } from '@/db/investments'
import type { Asset, FixedIncomeContract, Trade } from '@/investments/domain/types'
import { loadPortfolio } from '@/investments/data/load'
import { fakeMarket } from '@/market/testing'
import { ensureCaughtUp, runCatchUp } from './catch-up'

const T = '2026-12-01T12:00:00.000Z'
const wege: Asset = { symbol: 'WEGE3', name: 'WEG', assetClass: 'br_stock', currency: 'BRL', broker: '', objective: 'growth', exchange: 'b3' }
const vuaa: Asset = { symbol: 'VUAA', name: 'Vanguard', assetClass: 'intl_stock', currency: 'USD', broker: '', objective: 'growth', exchange: 'us' }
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
    await saveAccounts(t, 'u1', [{ id: 'card', name: 'Cartão', kind: 'credit_card', groupName: '', closingDay: 8, dueDay: 15, linkedAccountId: null, order: 0, currency: 'BRL' }], new Set(), T)
    await saveCategories(t, 'u1', [{ id: 'music', name: 'Música', type: 'expense', parentId: null, order: 0 }], new Set(), T)
    await saveRecurrences(t, 'u1', [{ id: 'r1', kind: 'expense', frequency: 'monthly', accountId: 'card', toAccountId: null, categoryId: 'music', amountCents: 1290, description: 'spotify', nextDate: '2026-11-02', endDate: null }], new Set(), T)
    await saveAssets(t, 'u1', [wege, vuaa], T)
    await saveContracts(t, 'u1', [selic], T)
    await saveTrades(t, 'u1', [
      buy('t1', 'WEGE3', '2026-12-17', { quantity: 10, unitPrice: 46 }),
      buy('t2', 'VUAA', '2026-12-17', { quantity: 2, unitPrice: 140, currency: 'USD', fxRate: 5.6 }),
      buy('t3', 'RF-SELIC', '2026-12-18', { quantity: 1000 }),
    ], T)
  })
})
afterEach(() => conn.client.close())

describe('recuperação ao abrir', () => {
  it('3 semanas depois: recorrências, mercado e histórico em dia', async () => {
    const report = await runCatchUp(conn.db, 'u1', fakeMarket().deps)
    expect(report.today).toBe('2026-12-24')
    // Spotify de 02/11 e 02/12; a regra avança para 02/01.
    expect(report.recurrences).toBe(2)
    const finance = await readFinance(conn.db, 'u1')
    expect(finance.transactions.map((t) => t.id).sort()).toEqual(['r1_2026-11-02_1', 'r1_2026-12-02_1'])
    expect(finance.recurrences[0]!.nextDate).toBe('2027-01-02')

    expect(report.history).toEqual({ from: '2026-12-17', to: '2026-12-24', days: 8 })
    const { history } = await readHistory(conn.db, 'u1')
    const last = history.at(-1)!
    // 10 WEGE3 a 47,09 + 2 VUAA a 143,44 × PTAX de 24/12 + Selic marcada na curva.
    expect(last.date).toBe('2026-12-24')
    expect(last.totalBRL).toBeGreaterThan(470.9 + 2 * 143 * 5.5 + 1000)
  })

  it('a carteira de hoje usa o último fechamento, a PTAX e a renda fixa marcada na curva', async () => {
    await runCatchUp(conn.db, 'u1', fakeMarket().deps)
    const { positions, summary } = await loadPortfolio(conn.db, 'u1', '2026-12-24')
    expect(positions.find((p) => p.symbol === 'WEGE3')!.currentPrice).toBe(47.09)
    expect(positions.find((p) => p.symbol === 'RF-SELIC')!.marketValueBRL).toBeGreaterThan(1000)
    const { history } = await readHistory(conn.db, 'u1')
    expect(summary.totalBRL).toBeCloseTo(history.at(-1)!.totalBRL, 2)
  })

  it('segunda vez no mesmo dia não faz nada; histórico sujo refaz só dali', async () => {
    await runCatchUp(conn.db, 'u1', fakeMarket().deps)
    expect(await ensureCaughtUp(conn.db, 'u1', fakeMarket().deps)).toBeNull()

    await saveTrades(conn.db, 'u1', [buy('t9', 'WEGE3', '2026-12-19', { quantity: 5 })], T)
    await markHistoryDirty(conn.db, 'u1', '2026-12-19')
    const again = await ensureCaughtUp(conn.db, 'u1', fakeMarket().deps)
    expect(again!.history!.from).toBe('2026-12-19')
    expect((await readJob(conn.db, 'u1', 'history')).dirtyFrom).toBeNull()
  })

  it('sem internet: recorrências e histórico seguem, cotações viram aviso', async () => {
    const offline = { ...fakeMarket().deps, fetch: async () => { throw new Error('sem rede') } }
    const report = await runCatchUp(conn.db, 'u1', offline)
    expect(report.recurrences).toBe(2)
    expect(report.warnings.length).toBeGreaterThan(0)
    expect(report.history).not.toBeNull()
  })
})
