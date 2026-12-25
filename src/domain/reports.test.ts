import { describe, expect, it } from 'vitest'
import { cardStatements, cardSummary, lastClosing } from './card'
import {
  accountOverview,
  calendarMonth,
  categoryBreakdown,
  groupByDay,
  monthSummary,
  monthlySeries,
  netWorthSeries,
} from './reports'
import type { Account, Category, Transaction } from './types'

const acct = (id: string, kind: Account['kind'], extra: Partial<Account> = {}): Account => ({
  id, name: id, kind, groupName: '', closingDay: null, dueDay: null, linkedAccountId: null, order: 0, currency: 'BRL', ...extra,
})
const cat = (id: string, name: string, type: Category['type'], parentId: string | null = null): Category => ({ id, name, type, parentId, order: 0 })

let n = 0
const tx = (p: Partial<Transaction> & Pick<Transaction, 'kind' | 'date' | 'accountId' | 'amountCents'>): Transaction => ({
  id: `t${++n}`, toAccountId: null, categoryId: null, description: '', tags: [], installment: null, recurrenceId: null,
  excludeFromReports: false, sourceUids: [], ...p,
})

const categories = [cat('food', 'Food', 'expense'), cat('lunch', 'Lunch', 'expense', 'food'), cat('fun', 'Fun', 'expense'), cat('sal', 'Salary', 'income')]

const txs = [
  tx({ kind: 'income', date: '2026-12-05', accountId: 'bank', amountCents: 3000_00, categoryId: 'sal' }),
  tx({ kind: 'expense', date: '2026-12-05', accountId: 'bank', amountCents: 40_00, categoryId: 'lunch' }),
  tx({ kind: 'expense', date: '2026-12-05', accountId: 'bank', amountCents: 60_00, categoryId: 'food' }),
  tx({ kind: 'expense', date: '2026-12-10', accountId: 'bank', amountCents: 25_00, categoryId: 'fun' }),
  tx({ kind: 'expense', date: '2026-12-11', accountId: 'bank', amountCents: 500_00 }), // sem categoria
  tx({ kind: 'expense', date: '2026-12-12', accountId: 'bank', amountCents: 999_00, categoryId: 'fun', excludeFromReports: true }),
  tx({ kind: 'transfer', date: '2026-12-12', accountId: 'bank', toAccountId: 'card', amountCents: 100_00 }),
  tx({ kind: 'adjustment', date: '2026-12-13', accountId: 'bank', amountCents: 7_00 }),
  tx({ kind: 'expense', date: '2026-11-20', accountId: 'bank', amountCents: 80_00, categoryId: 'fun' }),
]

describe('monthSummary', () => {
  it('soma receita e despesa do mês; ignora transferência, ajuste e "fora dos relatórios"', () => {
    expect(monthSummary(txs, '2026-12')).toEqual({ incomeCents: 3000_00, expenseCents: 625_00, balanceCents: 2375_00 })
  })
  it('mês sem movimento', () => {
    expect(monthSummary(txs, '2026-01')).toEqual({ incomeCents: 0, expenseCents: 0, balanceCents: 0 })
  })
})

describe('groupByDay', () => {
  const days = groupByDay(txs, '2026-12')
  it('dias do mais recente para o mais antigo', () => {
    expect(days.map((d) => d.date)).toEqual(['2026-12-13', '2026-12-12', '2026-12-11', '2026-12-10', '2026-12-05'])
  })
  it('lista mostra todos os tipos, mas os totais do dia só contam receita/despesa de relatório', () => {
    const d12 = days.find((d) => d.date === '2026-12-12')
    expect(d12?.items).toHaveLength(2) // a transferência e a despesa fora dos relatórios aparecem
    expect(d12?.expenseCents).toBe(0)
    const d5 = days.find((d) => d.date === '2026-12-05')
    expect(d5).toMatchObject({ incomeCents: 3000_00, expenseCents: 100_00 })
  })
})

describe('categoryBreakdown', () => {
  const b = categoryBreakdown(txs, categories, '2026-12', 'expense')
  it('subcategoria soma na categoria de topo; ordena da maior para a menor', () => {
    expect(b.totalCents).toBe(625_00)
    expect(b.slices.map((s) => [s.name, s.cents])).toEqual([['Sem categoria', 500_00], ['Food', 100_00], ['Fun', 25_00]])
  })
  it('guarda o detalhe das subcategorias e as frações somam 1', () => {
    const food = b.slices.find((s) => s.name === 'Food')
    expect(food?.children).toEqual([{ id: 'lunch', name: 'Lunch', cents: 40_00 }])
    expect(b.slices.reduce((s, x) => s + x.share, 0)).toBeCloseTo(1)
  })
  it('receitas separadas das despesas', () => {
    expect(categoryBreakdown(txs, categories, '2026-12', 'income').slices[0]).toMatchObject({ name: 'Salary', cents: 3000_00 })
  })
})

describe('séries', () => {
  it('monthlySeries devolve N meses terminando no informado, do mais antigo ao mais novo', () => {
    const s = monthlySeries(txs, '2026-12', 3)
    expect(s.map((p) => p.month)).toEqual(['2026-10', '2026-11', '2026-12'])
    expect(s[1]).toMatchObject({ expenseCents: 80_00 })
  })
  it('netWorthSeries acumula, conta ajuste, ignora transferência e é null antes do 1º lançamento', () => {
    const s = netWorthSeries(txs, '2026-12', 3)
    expect(s[0]?.cents).toBeNull() // outubro: nada ainda
    expect(s[1]?.cents).toBe(-80_00)
    expect(s[2]?.cents).toBe(-80_00 + 3000_00 - 40_00 - 60_00 - 25_00 - 500_00 - 999_00 + 7_00)
  })
})

describe('calendarMonth', () => {
  it('semanas completas de 7 dias, começando no domingo (dez/2026 começa numa terça)', () => {
    const weeks = calendarMonth(txs, '2026-12')
    expect(weeks.every((w) => w.length === 7)).toBe(true)
    expect(weeks).toHaveLength(5)
    expect(weeks[0]?.[0]?.date).toBe('2026-11-29') // domingo anterior
    expect(weeks[0]?.[2]?.date).toBe('2026-12-01')
    expect(weeks[4]?.[6]?.date).toBe('2027-01-02')
  })

  it('segunda como primeiro dia da semana', () => {
    const weeks = calendarMonth(txs, '2026-12', 1)
    expect(weeks[0]?.[0]?.date).toBe('2026-11-30')
  })

  it('totais por dia seguem a regra dos relatórios; dias de preenchimento dos meses vizinhos ficam zerados', () => {
    const all = calendarMonth(txs, '2026-12').flat()
    const d5 = all.find((d) => d.date === '2026-12-05')
    expect(d5).toMatchObject({ inMonth: true, incomeCents: 3000_00, expenseCents: 100_00, count: 3 })
    const d12 = all.find((d) => d.date === '2026-12-12')
    expect(d12).toMatchObject({ expenseCents: 0, count: 2 }) // fora dos relatórios + transferência: contam como lançamento, não como gasto
    const filler = all.find((d) => d.date === '2026-11-29')
    expect(filler).toMatchObject({ inMonth: false, expenseCents: 0, count: 0 })
  })

  it('mês de fevereiro bissexto e mês que cabe em 4 semanas', () => {
    expect(calendarMonth([], '2028-02').flat().filter((d) => d.inMonth)).toHaveLength(29)
    expect(calendarMonth([], '2026-02')).toHaveLength(4) // fev/2026 começa num domingo e tem 28 dias
  })
})

describe('accountOverview', () => {
  const accounts = [acct('bank', 'account'), acct('card', 'credit_card', { closingDay: 9, dueDay: 15 }), acct('old', 'account')]
  it('separa ativos e dívidas; arquivadas ficam de fora; asOf exclui o futuro', () => {
    const o = accountOverview(accounts, new Set(['old']), [...txs, tx({ kind: 'expense', date: '2027-01-01', accountId: 'bank', amountCents: 1 })], '2026-12-31')
    expect(o.rows.map((r) => r.account.id)).toEqual(['bank', 'card'])
    expect(o.debtsCents).toBe(0) // só a transferência para o cartão (cartão positivo)
    expect(o.netWorthCents).toBe(o.assetsCents + o.debtsCents)
  })
  it('cartão com dívida entra em dívidas', () => {
    const o = accountOverview(accounts, new Set(), [tx({ kind: 'expense', date: '2026-12-01', accountId: 'card', amountCents: 50_00 })], '2026-12-31')
    expect(o.debtsCents).toBe(-50_00)
  })
})

describe('cardSummary', () => {
  const card = acct('card', 'credit_card', { closingDay: 9, dueDay: 15 })

  it('lastClosing: no dia do fechamento a fatura já fechou; antes dele vale o mês anterior', () => {
    expect(lastClosing('2026-12-09', 9)).toBe('2026-12-09')
    expect(lastClosing('2026-12-08', 9)).toBe('2026-11-09')
    expect(lastClosing('2027-01-03', 9)).toBe('2026-12-09')
    expect(lastClosing('2026-03-05', 31)).toBe('2026-02-28') // 31 em fevereiro
  })

  it('fatura fechada a pagar = despesas antes do fechamento − pagamentos; em andamento = depois', () => {
    const list = [
      tx({ kind: 'expense', date: '2026-11-20', accountId: 'card', amountCents: 300_00 }), // fatura de dez (fechou em 9/12)
      tx({ kind: 'expense', date: '2026-12-08', accountId: 'card', amountCents: 50_00 }), // também dez
      tx({ kind: 'expense', date: '2026-12-09', accountId: 'card', amountCents: 70_00 }), // dia do fechamento → jan
      tx({ kind: 'expense', date: '2026-12-18', accountId: 'card', amountCents: 30_00 }),
      tx({ kind: 'expense', date: '2027-02-01', accountId: 'card', amountCents: 999_00 }), // futuro: nem entra
      tx({ kind: 'transfer', date: '2026-12-15', accountId: 'bank', toAccountId: 'card', amountCents: 100_00 }),
    ]
    expect(cardSummary(card, list, '2026-12-20')).toEqual({
      closedOn: '2026-12-09',
      dueOn: '2026-12-15',
      closedUnpaidCents: 250_00,
      inProgressCents: 100_00,
    })
  })

  it('estorno reduz a fatura fechada; pagamento a mais não deixa negativo', () => {
    const list = [
      tx({ kind: 'expense', date: '2026-11-20', accountId: 'card', amountCents: 100_00 }),
      tx({ kind: 'income', date: '2026-11-25', accountId: 'card', amountCents: 40_00 }),
    ]
    expect(cardSummary(card, list, '2026-12-20').closedUnpaidCents).toBe(60_00)
    const paid = [...list, tx({ kind: 'transfer', date: '2026-12-10', accountId: 'bank', toAccountId: 'card', amountCents: 500_00 })]
    expect(cardSummary(card, paid, '2026-12-20').closedUnpaidCents).toBe(0)
  })

  it('bate com o FIFO de cardStatements quando não há fatura só de estorno', () => {
    const list = [
      tx({ kind: 'expense', date: '2026-10-02', accountId: 'card', amountCents: 120_00 }),
      tx({ kind: 'expense', date: '2026-11-12', accountId: 'card', amountCents: 80_00 }),
      tx({ kind: 'transfer', date: '2026-11-15', accountId: 'bank', toAccountId: 'card', amountCents: 150_00 }),
    ]
    const today = '2026-12-20'
    const open = cardStatements(card, list).filter((s) => s.closesOn <= today).reduce((sum, s) => sum + (s.totalCents - s.paidCents), 0)
    expect(cardSummary(card, list, today).closedUnpaidCents).toBe(Math.max(0, open))
  })

  it('recusa conta que não é cartão de crédito', () => {
    expect(() => cardSummary(acct('bank', 'account'), [], '2026-12-20')).toThrow(/cartão de crédito/)
  })
})
