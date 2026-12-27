import { describe, expect, it } from 'vitest'
import type { Account, Category, Recurrence, Transaction } from '@/domain/types'
import type { FinanceData as SheetData } from '@/db/finance'
import { updateTransactionSchema } from '@/lib/schemas'
import { catalog, checkData, overview, periodReport, searchTransactions, transactionInput } from './queries'

const account = (id: string, name: string, extra: Partial<Account> = {}): Account => ({
  id,
  name,
  kind: 'account',
  groupName: '',
  closingDay: null,
  dueDay: null,
  linkedAccountId: null,
  order: 0,
  currency: 'BRL',
  ...extra,
})
const tx = (id: string, extra: Partial<Transaction>): Transaction => ({
  id,
  kind: 'expense',
  date: '2026-03-10',
  accountId: 'banco',
  toAccountId: null,
  categoryId: null,
  amountCents: 1000,
  description: '',
  tags: [],
  installment: null,
  recurrenceId: null,
  excludeFromReports: false,
  sourceUids: [],
  ...extra,
})

const categories: Category[] = [
  { id: 'alim', name: 'Alimentação', type: 'expense', parentId: null, order: 0 },
  { id: 'merc', name: 'Mercado', type: 'expense', parentId: 'alim', order: 0 },
  { id: 'sal', name: 'Salário', type: 'income', parentId: null, order: 0 },
]
const recurrence: Recurrence = {
  id: 'aluguel',
  kind: 'expense',
  frequency: 'monthly',
  accountId: 'banco',
  toAccountId: null,
  categoryId: null,
  amountCents: 150000,
  description: 'Aluguel',
  nextDate: '2026-03-01',
  endDate: null,
}

function data(): SheetData {
  return {
    fx: {},
    accounts: [account('banco', 'Banco'), account('cartao', 'Cartão', { kind: 'credit_card', closingDay: 5, dueDay: 12 }), account('velha', 'Velha')],
    categories,
    transactions: [
      tx('s', { kind: 'income', categoryId: 'sal', amountCents: 500000, date: '2026-03-05' }),
      tx('m1', { categoryId: 'merc', amountCents: 12345, description: 'Feira do Pão', date: '2026-03-08' }),
      tx('m2', { accountId: 'cartao', categoryId: 'merc', amountCents: 5000, date: '2026-03-09' }),
      tx('dup1', { amountCents: 777, description: 'Café' }),
      tx('dup2', { amountCents: 777, description: 'café' }),
      tx('fev', { date: '2026-02-20', categoryId: 'alim', amountCents: 2000 }),
      tx('fut', { date: '2026-04-15', amountCents: 999 }),
      tx('velha-saldo', { kind: 'adjustment', accountId: 'velha', amountCents: 300 }),
    ],
    recurrences: [recurrence],
    archivedAccountIds: new Set(['velha']),
    archivedCategoryIds: new Set(),
    inactiveRecurrenceIds: new Set(),
    stamps: new Map([['m1', '2026-03-08T10:00:00.000Z']]),
    issues: [{ sheet: 'Lançamentos', row: 7, messages: ['Data inválida'] }],
  }
}

const TODAY = '2026-03-20'

describe('consultas para o agente', () => {
  it('visão geral: saldos de hoje em reais, sem o futuro', () => {
    const o = overview(data(), TODAY)
    expect(o.accounts.find((a) => a.id === 'banco')?.balance).toBe(4841.01) // 5000 − 123,45 − 7,77 − 7,77 − 20
    expect(o.accounts.find((a) => a.id === 'velha')).toBeUndefined()
    expect(o.futureTransactions).toBe(1)
    expect(o.currentMonth).toMatchObject({ month: '2026-03', income: 5000 })
    expect(o.cards.map((c) => c.cardId)).toEqual(['cartao'])
    expect(o.rowsWithProblems).toBe(1)
  })

  it('busca: mês corrente por padrão, categoria inclui filhas, texto sem acento', () => {
    expect(searchTransactions(data(), {}, TODAY).period).toEqual({ from: '2026-03-01', to: '2026-03-31' })
    expect(searchTransactions(data(), {}, TODAY).total).toBe(6)
    const byCat = searchTransactions(data(), { categoryId: 'alim', from: '2026-01-01' }, TODAY)
    expect(byCat.transactions.map((t) => t.id).sort()).toEqual(['fev', 'm1', 'm2'])
    const byText = searchTransactions(data(), { text: 'pao' }, TODAY)
    expect(byText.transactions[0]).toMatchObject({ id: 'm1', amount: 123.45, category: 'Alimentação › Mercado', updatedAt: '2026-03-08T10:00:00.000Z' })
  })

  it('relatório do mês soma subcategorias no pai', () => {
    const r = periodReport(data(), '2026-03') as { expenseByCategory: { categories: { id: string | null; amount: number }[] } }
    expect(r.expenseByCategory.categories.find((c) => c.id === 'alim')?.amount).toBe(173.45)
    expect(() => periodReport(data(), 'março')).toThrow()
  })

  it('verificação aponta problemas, recorrência atrasada, duplicados e arquivada com saldo', () => {
    const c = checkData(data(), TODAY)
    expect(c.rowsWithProblems).toHaveLength(1)
    expect(c.overdueRecurrences.map((r) => r.id)).toEqual(['aluguel'])
    expect(c.possibleDuplicates.map((g) => g.map((t) => t.id).sort())).toEqual([['dup1', 'dup2']])
    expect(c.archivedAccountsWithBalance).toEqual([{ id: 'velha', name: 'Velha', balance: 3 }])
    expect(c.uncategorized.count).toBe(2) // dup1 e dup2 (o ajuste não conta; o futuro fica de fora)
  })

  it('catálogo agrupa categorias em dois níveis', () => {
    const exp = catalog(data(), TODAY).categories.find((g) => g.type === 'expense')
    expect(exp?.items).toEqual([{ id: 'alim', name: 'Alimentação', archived: false, children: [{ id: 'merc', name: 'Mercado', archived: false }] }])
  })

  it('forma editável de um lançamento passa no schema de edição do app', () => {
    const t = data().transactions.find((x) => x.id === 'm1')!
    expect(updateTransactionSchema.parse(transactionInput(t, 'x'))).toMatchObject({ amount: 123.45, categoryId: 'merc', expectedUpdatedAt: 'x' })
  })
})
