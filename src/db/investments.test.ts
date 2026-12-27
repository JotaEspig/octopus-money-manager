import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Asset, FixedIncomeContract, Trade } from '@/investments/domain/types'
import { openTestDb, type OpenDb } from './client'
import { ensureUser, inTransaction } from './finance'
import { deleteTrade, readInvestments, readLegacyHistory, saveAssets, saveContracts, saveLegacyHistory, saveTargets, saveTrades } from './investments'

const T1 = '2026-12-26T10:00:00.000Z'
const T2 = '2026-12-26T11:00:00.000Z'

const asset: Asset = { symbol: 'VUAA', name: 'Vanguard S&P 500', assetClass: 'intl_stock', currency: 'USD', objective: 'growth', exchange: 'lse' }
const contract: FixedIncomeContract = {
  symbol: 'RF-TESOURO-SELIC-2031', name: 'Tesouro Selic 2031', issuer: 'Tesouro', indexer: 'cdi', rate: 1, issueDate: '2026-08-25', maturity: '2031-03-01',
  dailyLiquidity: true, fgc: false, marketValue: 0, objective: 'liquidity',
}
const trade = (id: string, extra: Partial<Trade> = {}): Trade => ({
  id, date: '2026-09-01', kind: 'buy', symbol: 'VUAA', quantity: 3.47853, unitPrice: 142.1, currency: 'USD', fees: 0, fxRate: 5.4, note: '', accountId: null, ...extra,
})

let conn: OpenDb
beforeEach(async () => {
  conn = await openTestDb()
  await ensureUser(conn.db, { id: 'u1', email: 'a@b.c' })
})
afterEach(() => conn.client.close())

describe('investimentos no banco', () => {
  it('ida e volta de ativo, contrato de renda fixa e operações', async () => {
    await inTransaction(conn.db, async (t) => {
      // Operação antes do ativo, na mesma transação: a FK adiada deixa.
      await saveTrades(t, 'u1', [trade('t1'), trade('t2', { symbol: contract.symbol, quantity: 5719.17, unitPrice: 1, currency: 'BRL', fxRate: 1 })], T1)
      await saveAssets(t, 'u1', [asset], T1)
      await saveContracts(t, 'u1', [contract], T1)
    })
    const data = await readInvestments(conn.db, 'u1')
    expect(data.assets).toEqual([asset])
    expect(data.contracts).toEqual([contract])
    expect(data.trades).toEqual([trade('t1'), trade('t2', { symbol: contract.symbol, quantity: 5719.17, unitPrice: 1, currency: 'BRL', fxRate: 1 })])
  })

  it('desfazer é lógico; regravar traz de volta', async () => {
    await saveAssets(conn.db, 'u1', [asset], T1)
    await saveTrades(conn.db, 'u1', [trade('t1')], T1)
    expect(await deleteTrade(conn.db, 'u1', 't1', T2)).toBe(true)
    expect(await deleteTrade(conn.db, 'u1', 't1', T2)).toBe(false)
    expect((await readInvestments(conn.db, 'u1')).trades).toEqual([])
    await saveTrades(conn.db, 'u1', [trade('t1')], T2)
    expect((await readInvestments(conn.db, 'u1')).trades).toHaveLength(1)
  })

  it('operação de ativo não cadastrado é recusada', async () => {
    await expect(saveTrades(conn.db, 'u1', [trade('t1', { symbol: 'NAO-EXISTE' })], T1)).rejects.toThrow()
  })

  it('metas por classe e por objetivo, substituídas por inteiro', async () => {
    await saveTargets(conn.db, 'u1', 'class', new Map([['fixed_income', 0.4], ['intl_stock', 0.45]]))
    await saveTargets(conn.db, 'u1', 'objective', new Map([['liquidity', 0.1]]))
    await saveTargets(conn.db, 'u1', 'class', new Map([['fixed_income', 0.5]]))
    const data = await readInvestments(conn.db, 'u1')
    expect(data.targets).toEqual(new Map([['fixed_income', 0.5]]))
    expect(data.objectiveTargets).toEqual(new Map([['liquidity', 0.1]]))
  })

  it('histórico legado guardado como veio', async () => {
    const rows: { date: string; totalBRL: number; parts: Record<string, number> }[] = [
      { date: '2026-08-30', totalBRL: 32985.56, parts: { fixed_income: 20000, goal_liquidity: 5000 } },
      { date: '2026-09-06', totalBRL: 43151.92, parts: {} },
    ]
    await saveLegacyHistory(conn.db, 'u1', rows)
    expect(await readLegacyHistory(conn.db, 'u1')).toEqual(rows)
  })
})
