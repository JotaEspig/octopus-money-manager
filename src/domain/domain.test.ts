import { describe, expect, it } from 'vitest'
import { accountBalances } from './balances'
import { cardStatements, statementFor } from './card'
import { buildInstallments } from './installments'
import type { Account, Transaction } from './types'
import { splitCents } from '@/lib/money'
import { addMonths } from '@/lib/dates'

const acct = (id: string, kind: Account['kind'], extra: Partial<Account> = {}): Account => ({
  id,
  name: id,
  kind,
  groupName: '',
  closingDay: null,
  dueDay: null,
  linkedAccountId: null,
  order: 0,
  currency: 'BRL',
  ...extra,
})

let n = 0
const tx = (p: Partial<Transaction> & Pick<Transaction, 'kind' | 'date' | 'accountId' | 'amountCents'>): Transaction => ({
  id: `t${++n}`,
  toAccountId: null,
  categoryId: null,
  description: '',
  tags: [],
  installment: null,
  recurrenceId: null,
  excludeFromReports: false,
  sourceUids: [],
  ...p,
})

describe('accountBalances', () => {
  const bank = acct('bank', 'account')
  const card = acct('card', 'credit_card', { closingDay: 9, dueDay: 15 })

  it('projeta saldo: receita, despesa, ajuste com sinal e transferência', () => {
    const b = accountBalances(
      [bank, card],
      [
        tx({ kind: 'adjustment', date: '2026-01-01', accountId: 'bank', amountCents: 100_00 }),
        tx({ kind: 'income', date: '2026-01-05', accountId: 'bank', amountCents: 3000_00 }),
        tx({ kind: 'expense', date: '2026-01-06', accountId: 'card', amountCents: 200_00 }),
        tx({ kind: 'transfer', date: '2026-01-15', accountId: 'bank', toAccountId: 'card', amountCents: 200_00 }),
      ],
    )
    expect(b.get('bank')).toBe(2900_00)
    expect(b.get('card')).toBe(0) // pagar a fatura zera a dívida
  })

  it('cartão com dívida fica negativo', () => {
    const b = accountBalances([card], [tx({ kind: 'expense', date: '2026-01-06', accountId: 'card', amountCents: 50_00 })])
    expect(b.get('card')).toBe(-50_00)
  })

  it('asOf deixa de fora o futuro (parcelas e recorrências já lançadas)', () => {
    const b = accountBalances(
      [bank],
      [
        tx({ kind: 'income', date: '2026-01-05', accountId: 'bank', amountCents: 10_00 }),
        tx({ kind: 'income', date: '2026-02-05', accountId: 'bank', amountCents: 99_00 }),
      ],
      '2026-01-31',
    )
    expect(b.get('bank')).toBe(10_00)
  })
})

describe('statementFor — compra no dia do fechamento vai para a PRÓXIMA fatura', () => {
  it('fecha dia 9, vence dia 15', () => {
    expect(statementFor('2026-03-08', 9, 15)).toEqual({ id: '2026-03', closesOn: '2026-03-09', dueOn: '2026-03-15' })
    expect(statementFor('2026-03-09', 9, 15).id).toBe('2026-04')
    expect(statementFor('2026-03-31', 9, 15).id).toBe('2026-04')
  })

  it('vencimento antes do fechamento cai no mês seguinte', () => {
    const s = statementFor('2026-03-10', 25, 5)
    expect(s).toEqual({ id: '2026-03', closesOn: '2026-03-25', dueOn: '2026-04-05' })
  })

  it('virada de ano', () => {
    expect(statementFor('2026-12-20', 9, 15)).toEqual({ id: '2027-01', closesOn: '2027-01-09', dueOn: '2027-01-15' })
  })

  it('fechamento 31 em fevereiro usa o último dia do mês', () => {
    expect(statementFor('2026-02-10', 31, 5).closesOn).toBe('2026-02-28')
  })
})

describe('cardStatements', () => {
  const card = acct('card', 'credit_card', { closingDay: 9, dueDay: 15 })

  it('estorno (receita no cartão) reduz a fatura', () => {
    const s = cardStatements(card, [
      tx({ kind: 'expense', date: '2026-03-01', accountId: 'card', amountCents: 435_05 }),
      tx({ kind: 'income', date: '2026-03-02', accountId: 'card', amountCents: 105_21 }),
    ])
    expect(s).toHaveLength(1)
    expect(s[0]?.totalCents).toBe(329_84)
  })

  it('pagamentos abatem da fatura mais antiga para a mais nova', () => {
    const s = cardStatements(card, [
      tx({ kind: 'expense', date: '2026-01-02', accountId: 'card', amountCents: 100_00 }),
      tx({ kind: 'expense', date: '2026-02-02', accountId: 'card', amountCents: 200_00 }),
      tx({ kind: 'transfer', date: '2026-01-15', accountId: 'bank', toAccountId: 'card', amountCents: 150_00 }),
    ])
    expect(s.map((x) => [x.id, x.paidCents, x.status])).toEqual([
      ['2026-01', 100_00, 'paid'],
      ['2026-02', 50_00, 'partial'],
    ])
  })

  it('recusa conta que não é cartão de crédito', () => {
    expect(() => cardStatements(acct('bank', 'account'), [])).toThrow(/cartão de crédito/)
  })
})

describe('parcelas', () => {
  it('splitCents soma exatamente o total, com o resto nas primeiras', () => {
    expect(splitCents(10000, 3)).toEqual([3334, 3333, 3333])
    expect(splitCents(10000, 3).reduce((a, b) => a + b, 0)).toBe(10000)
  })

  it('addMonths não transborda (31/jan + 1 mês)', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2026-11-15', 3)).toBe('2027-02-15')
  })

  it('buildInstallments gera N despesas mensais que somam o total', () => {
    const list = buildInstallments({
      groupId: 'g1',
      firstDate: '2026-01-31',
      totalCents: 525_25,
      installments: 5,
      accountId: 'card',
      categoryId: null,
      description: 'Voo',
    })
    expect(list.map((t) => t.date)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31'])
    expect(list.reduce((s, t) => s + t.amountCents, 0)).toBe(525_25)
    expect(list.map((t) => t.installment?.number)).toEqual([1, 2, 3, 4, 5])
  })
})
