import { describe, expect, it } from 'vitest'
import { accountBalances } from './balances'
import { monthSummary, netWorthSeries } from './reports'
import { withTradeEntries, type TradeCashMove } from './trade-entries'
import type { Account, Transaction } from './types'

const acc = (id: string, kind: Account['kind']): Account => ({ id, name: id, kind, groupName: '', closingDay: null, dueDay: null, linkedAccountId: null, order: 0, currency: 'BRL' })
const accounts = [acc('banco', 'account'), acc('rico', 'investment')]

const tx = (p: Partial<Transaction>): Transaction => ({
  id: 'x', kind: 'income', date: '2026-12-01', accountId: 'banco', toAccountId: null, categoryId: null, amountCents: 0,
  description: '', tags: [], installment: null, recurrenceId: null, excludeFromReports: false, sourceUids: [], ...p,
})

const ledger = [
  tx({ id: 'sal', kind: 'income', amountCents: 500000, categoryId: 'salario' }),
  tx({ id: 'aporte', kind: 'transfer', date: '2026-12-02', toAccountId: 'rico', amountCents: 300000 }),
]
const moves: TradeCashMove[] = [
  { tradeId: 'c1', date: '2026-12-03', accountId: 'rico', cents: -250000, description: 'Compra X' },
  { tradeId: 'd1', date: '2026-12-20', accountId: 'rico', cents: 1500, description: 'Provento X' },
]

describe('withTradeEntries', () => {
  const all = withTradeEntries(ledger, moves)

  it('a conta da corretora guarda só o caixa: aporte − compra + provento', () => {
    const b = accountBalances(accounts, all)
    expect(b.get('rico')).toBe(300000 - 250000 + 1500)
    expect(b.get('banco')).toBe(200000)
  })

  it('compra e provento não são receita nem despesa', () => {
    const m = monthSummary(all, '2026-12')
    expect(m.incomeCents).toBe(500000)
    expect(m.expenseCents).toBe(0)
  })

  it('patrimônio de Finanças cai o valor que virou ativo', () => {
    expect(netWorthSeries(all, '2026-12', 1)[0]!.cents).toBe(500000 - 250000 + 1500)
  })

  it('marca o lançamento como vindo da operação e ignora efeito zero', () => {
    const entries = withTradeEntries([], [...moves, { tradeId: 'z', date: '2026-12-04', accountId: 'rico', cents: 0, description: '' }])
    expect(entries.map((e) => [e.id, e.tradeId, e.kind])).toEqual([
      ['trade:c1', 'c1', 'adjustment'],
      ['trade:d1', 'd1', 'adjustment'],
    ])
  })
})
