import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openTestDb, type OpenDb } from '@/db/client'
import { ensureUser, readFinance, saveAccounts } from '@/db/finance'
import { accountBalances } from '@/domain/balances'
import type { Account } from '@/domain/types'
import { readJob } from '@/db/history'
import { readInvestments, saveAssets, saveTrades } from '@/db/investments'
import type { Asset } from '@/investments/domain/types'
import { fakeMarket } from '@/market/testing'

// Os comandos chamam a recuperação; aqui ela roda com o mercado falso.
vi.mock('@/server/catch-up', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/server/catch-up')>()
  return { ...real, ensureCaughtUp: (db: never, userId: string) => real.ensureCaughtUp(db, userId, fakeMarket().deps) }
})
const { createTrade, removeTrade, updateAsset, updateTargets } = await import('./commands')

const T = '2026-12-01T00:00:00.000Z'
const vuaa: Asset = { symbol: 'VUAA', name: 'Vanguard', assetClass: 'intl_stock', currency: 'USD', objective: 'growth', exchange: 'us' }

const acc = (id: string, kind: Account['kind']): Account => ({ id, name: id, kind, groupName: '', closingDay: null, dueDay: null, linkedAccountId: null, order: 0, currency: 'BRL' })

let conn: OpenDb
beforeEach(async () => {
  conn = await openTestDb()
  await ensureUser(conn.db, { id: 'u1', email: 'a@b.c' })
  await saveAccounts(conn.db, 'u1', [acc('avenue', 'investment'), acc('banco', 'account'), acc('velha', 'investment'), { ...acc('avenue-usd', 'investment'), currency: 'USD' }], new Set(['velha']), T)
  await saveAssets(conn.db, 'u1', [vuaa], T)
  await saveTrades(conn.db, 'u1', [{ id: 't1', date: '2026-12-17', kind: 'buy', symbol: 'VUAA', quantity: 2, unitPrice: 140, currency: 'USD', fees: 0, fxRate: 5.6, note: '', accountId: null }], T)
})
afterEach(() => conn.client.close())

describe('cadastro e operações no banco', () => {
  it('corrigir a bolsa do VUAA liga a série de Londres e refaz o histórico', async () => {
    await updateAsset(conn.db, 'u1', 'VUAA', { name: 'Vanguard S&P 500', objective: 'growth', exchange: 'lse' })
    const row = await conn.client.execute("select series_key, exchange from instruments where symbol = 'VUAA'")
    expect(row.rows[0]).toMatchObject({ series_key: 'VUAA@lse', exchange: 'lse' })
    expect((await readJob(conn.db, 'u1', 'history')).dirtyFrom).toBeNull()
    expect((await readInvestments(conn.db, 'u1')).assets[0]!.name).toBe('Vanguard S&P 500')
  })

  it('operação de ativo não cadastrado é recusada com mensagem clara', async () => {
    await expect(createTrade(conn.db, 'u1', { trade: { date: '2026-12-18', kind: 'buy', symbol: 'XYZ', quantity: 1, unitPrice: 1, currency: 'USD', fees: 0, fxRate: 5, note: '', accountId: 'avenue' } })).rejects.toThrow('não está cadastrado')
  })

  it('registrar e desfazer operação', async () => {
    const trade = await createTrade(conn.db, 'u1', { trade: { date: '2026-12-18', kind: 'buy', symbol: 'VUAA', quantity: 1, unitPrice: 141, currency: 'USD', fees: 0, fxRate: 5.6, note: '', accountId: 'avenue' } })
    expect((await readInvestments(conn.db, 'u1')).trades).toHaveLength(2)
    expect(await removeTrade(conn.db, 'u1', trade.id)).toBe(true)
    expect((await readInvestments(conn.db, 'u1')).trades).toHaveLength(1)
  })

  it('a operação sai do caixa da corretora no Finanças, sem virar despesa', async () => {
    await createTrade(conn.db, 'u1', { trade: { date: '2026-12-18', kind: 'buy', symbol: 'VUAA', quantity: 1, unitPrice: 141, currency: 'USD', fees: 1, fxRate: 5.6, note: '', accountId: 'avenue' } })
    const data = await readFinance(conn.db, 'u1', { withTrades: true })
    expect(accountBalances(data.accounts, data.transactions).get('avenue')).toBe(-79520)
    const entry = data.transactions.find((t) => t.tradeId)!
    expect(entry).toMatchObject({ kind: 'adjustment', accountId: 'avenue', description: 'Compra VUAA' })
    // A operação antiga sem conta não mexe em saldo; a leitura crua não vê nenhuma.
    expect(data.transactions.filter((t) => t.tradeId)).toHaveLength(1)
    expect((await readFinance(conn.db, 'u1')).transactions).toHaveLength(0)
  })

  it('conta que não é de investimento, ou arquivada, é recusada', async () => {
    const trade = { date: '2026-12-18', kind: 'buy' as const, symbol: 'VUAA', quantity: 1, unitPrice: 141, currency: 'USD' as const, fees: 0, fxRate: 5.6, note: '' }
    await expect(createTrade(conn.db, 'u1', { trade: { ...trade, accountId: 'banco' } })).rejects.toThrow('não é uma conta de investimento')
    await expect(createTrade(conn.db, 'u1', { trade: { ...trade, accountId: 'velha' } })).rejects.toThrow('arquivada')
    await expect(createTrade(conn.db, 'u1', { trade: { ...trade, accountId: 'sumiu' } })).rejects.toThrow('não existe')
    await expect(createTrade(conn.db, 'u1', { trade: { ...trade, accountId: null } })).rejects.toThrow('Escolha a conta')
  })

  it('conta em dólar recebe o valor da operação em dólar, sem câmbio; operação em real é recusada', async () => {
    await createTrade(conn.db, 'u1', { trade: { date: '2026-12-18', kind: 'buy', symbol: 'VUAA', quantity: 1, unitPrice: 141, currency: 'USD', fees: 1, fxRate: 5.6, note: '', accountId: 'avenue-usd' } })
    const data = await readFinance(conn.db, 'u1', { withTrades: true })
    expect(accountBalances(data.accounts, data.transactions).get('avenue-usd')).toBe(-14200)
    await expect(
      createTrade(conn.db, 'u1', { trade: { date: '2026-12-18', kind: 'buy', symbol: 'VUAA', quantity: 1, unitPrice: 141, currency: 'BRL', fees: 0, fxRate: 1, note: '', accountId: 'avenue-usd' } }),
    ).rejects.toThrow('é em USD')
  })

  it('metas: zero sai, o resto substitui', async () => {
    await updateTargets(conn.db, 'u1', { class: { intl_stock: 0.6, br_fii: 0 }, objective: { growth: 1 } })
    const data = await readInvestments(conn.db, 'u1')
    expect(data.targets).toEqual(new Map([['intl_stock', 0.6]]))
    expect(data.objectiveTargets).toEqual(new Map([['growth', 1]]))
  })
})
