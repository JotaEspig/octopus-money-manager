import { describe, expect, it } from 'vitest'
import type { Account, Category, Recurrence, Transaction } from '@/domain/types'
import { ConflictError, InputError, NotFoundError } from '@/lib/errors'
import { createTransactionSchema, payCardSchema, updateRecurrenceSchema, updateTransactionSchema } from '@/lib/schemas'
import { assertUnchanged, planCreate, planPayCard, planUpdate, planUpdateRecurrence, type Catalog } from './plan'

const acct = (id: string, kind: Account['kind'] = 'account', extra: Partial<Account> = {}): Account => ({
  id, name: id, kind, groupName: '', closingDay: null, dueDay: null, linkedAccountId: null, order: 0, currency: 'BRL', ...extra,
})
const cat = (id: string, type: Category['type']): Category => ({ id, name: id, type, parentId: null, order: 0 })

const catalog: Catalog = {
  accounts: [acct('bank'), acct('wallet'), acct('card', 'credit_card', { closingDay: 9, dueDay: 15 }), acct('old')],
  categories: [cat('food', 'expense'), cat('salary', 'income')],
  archivedAccountIds: new Set(['old']),
}

let n = 0
const deps = { newId: () => `id-${++n}` }
const parse = (over: Record<string, unknown>) =>
  createTransactionSchema.parse({ kind: 'expense', date: '2026-12-20', accountId: 'bank', amount: 100, categoryId: 'food', ...over })

describe('schemas', () => {
  it('valor em reais com no máximo 2 casas, data real, destino da transferência', () => {
    expect(() => parse({ amount: 10.005 })).toThrow()
    expect(() => parse({ date: '2026-02-31' })).toThrow()
    expect(() => parse({ kind: 'transfer', categoryId: null })).toThrow(/destino/i)
    expect(() => parse({ kind: 'transfer', toAccountId: 'bank', categoryId: null })).toThrow(/mesma conta/i)
  })
  it('só despesa parcela; parcelada e recorrente não combinam; ajuste aceita sinal', () => {
    expect(() => parse({ kind: 'income', categoryId: 'salary', installments: 3 })).toThrow(/parcelada/i)
    expect(() => parse({ installments: 3, repeatMonthly: true })).toThrow()
    expect(parse({ kind: 'adjustment', amount: -18.27, categoryId: null }).amount).toBe(-18.27)
    expect(() => parse({ amount: -5 })).toThrow(/positivo/i)
  })
  it('pagar fatura exige valor positivo e conta de pagamento', () => {
    expect(() => payCardSchema.parse({ cardId: 'card', fromAccountId: '', date: '2026-12-20', amount: 10 })).toThrow()
    expect(() => payCardSchema.parse({ cardId: 'card', fromAccountId: 'bank', date: '2026-12-20', amount: 0 })).toThrow()
  })
})

describe('planCreate', () => {
  it('despesa simples: um lançamento, valor em centavos, descrição aparada', () => {
    const plan = planCreate(parse({ amount: 25.9, description: '  almoço  ' }), catalog, deps)
    expect(plan.recurrence).toBeNull()
    expect(plan.transactions).toHaveLength(1)
    expect(plan.transactions[0]).toMatchObject({ kind: 'expense', amountCents: 25_90, description: 'almoço', categoryId: 'food', installment: null })
  })

  it('recusa conta inexistente, arquivada e categoria de outro tipo', () => {
    expect(() => planCreate(parse({ accountId: 'nope' }), catalog, deps)).toThrow(InputError)
    expect(() => planCreate(parse({ accountId: 'old' }), catalog, deps)).toThrow(/arquivada/)
    expect(() => planCreate(parse({ categoryId: 'salary' }), catalog, deps)).toThrow(/é de receita/)
    expect(() => planCreate(parse({ categoryId: 'ghost' }), catalog, deps)).toThrow(/não existe mais/)
  })

  it('transferência não tem categoria, mesmo que venha uma', () => {
    const plan = planCreate(parse({ kind: 'transfer', toAccountId: 'wallet', categoryId: 'food' }), catalog, deps)
    expect(plan.transactions[0]).toMatchObject({ kind: 'transfer', toAccountId: 'wallet', categoryId: null })
  })

  it('compra parcelada: N despesas mensais que somam o total, mesmo grupo, ids únicos', () => {
    const plan = planCreate(parse({ amount: 100, installments: 3, accountId: 'card' }), catalog, deps)
    expect(plan.transactions.map((t) => t.date)).toEqual(['2026-12-20', '2027-01-20', '2027-02-20'])
    expect(plan.transactions.map((t) => t.amountCents)).toEqual([33_34, 33_33, 33_33])
    expect(plan.transactions.reduce((s, t) => s + t.amountCents, 0)).toBe(100_00)
    expect(new Set(plan.transactions.map((t) => t.installment?.groupId)).size).toBe(1)
    expect(new Set(plan.transactions.map((t) => t.id)).size).toBe(3)
    expect(plan.transactions.map((t) => t.installment?.number)).toEqual([1, 2, 3])
  })

  it('parcelada herda "fora dos relatórios"', () => {
    const plan = planCreate(parse({ installments: 2, excludeFromReports: true }), catalog, deps)
    expect(plan.transactions.every((t) => t.excludeFromReports)).toBe(true)
  })

  it('recorrência mensal: regra + 1ª ocorrência com ID <regra>_<data>_1 (o mesmo da geração das recorrências)', () => {
    const plan = planCreate(parse({ repeatMonthly: true, date: '2026-01-31' }), catalog, { newId: () => 'rule-1' })
    expect(plan.transactions[0]?.id).toBe('rule-1_2026-01-31_1')
    expect(plan.transactions[0]?.recurrenceId).toBe('rule-1')
    expect(plan.recurrence).toMatchObject({ id: 'rule-1', frequency: 'monthly', nextDate: '2026-02-28', endDate: null, amountCents: 100_00 })
  })
})

describe('planUpdate e conflito', () => {
  const existing: Transaction = {
    id: 'tx1', kind: 'expense', date: '2026-12-01', accountId: 'bank', toAccountId: null, categoryId: 'food', amountCents: 10_00,
    description: 'x', tags: [], installment: { groupId: 'g', number: 2, total: 5 }, recurrenceId: 'r', excludeFromReports: false, sourceUids: ['u'],
  }
  const edit = (over: Record<string, unknown> = {}) =>
    updateTransactionSchema.parse({ kind: 'expense', date: '2026-12-02', accountId: 'wallet', amount: 20, categoryId: 'food', expectedUpdatedAt: 'T1', ...over })

  it('altera os campos editáveis e preserva parcela, recorrência e origem', () => {
    const out = planUpdate('tx1', edit(), existing, 'T1', catalog)
    expect(out).toMatchObject({ date: '2026-12-02', accountId: 'wallet', amountCents: 20_00, installment: existing.installment, recurrenceId: 'r', sourceUids: ['u'] })
  })

  it('CONFLITO: o registro mudou depois da leitura', () => {
    expect(() => planUpdate('tx1', edit(), existing, 'T2-outra-gravacao', catalog)).toThrow(ConflictError)
  })

  it('sem carimbo esperado não checa; linha inexistente dá NotFound', () => {
    expect(() => planUpdate('tx1', edit({ expectedUpdatedAt: '' }), existing, 'qualquer', catalog)).not.toThrow()
    expect(() => planUpdate('tx1', edit(), undefined, undefined, catalog)).toThrow(NotFoundError)
  })

  it('lançamento calculado de uma operação do Investimentos não se edita por aqui', () => {
    const fromTrade: Transaction = { ...existing, id: 'trade:c1', kind: 'adjustment', tradeId: 'c1' }
    expect(() => planUpdate('trade:c1', edit(), fromTrade, undefined, catalog)).toThrow(/operação do Investimentos/)
  })

  it('mudar para transferência zera a categoria; conta arquivada ainda vale em edição de lançamento antigo', () => {
    const out = planUpdate('tx1', edit({ kind: 'transfer', toAccountId: 'wallet', accountId: 'old', categoryId: 'food' }), existing, 'T1', catalog)
    expect(out).toMatchObject({ kind: 'transfer', categoryId: null, accountId: 'old' })
  })

  it('assertUnchanged', () => {
    expect(() => assertUnchanged('A', 'B')).toThrow(ConflictError)
    expect(() => assertUnchanged('A', 'A')).not.toThrow()
    expect(() => assertUnchanged('', 'B')).not.toThrow()
  })
})

describe('planPayCard', () => {
  it('vira uma transferência da conta para o cartão', () => {
    const input = planPayCard(payCardSchema.parse({ cardId: 'card', fromAccountId: 'bank', date: '2026-12-15', amount: 250.5 }), catalog)
    expect(input).toMatchObject({ kind: 'transfer', accountId: 'bank', toAccountId: 'card', amount: 250.5 })
    const plan = planCreate(createTransactionSchema.parse(input), catalog, deps)
    expect(plan.transactions[0]).toMatchObject({ kind: 'transfer', accountId: 'bank', toAccountId: 'card', amountCents: 250_50 })
  })
  it('recusa pagar conta que não é cartão de crédito ou pagar do próprio cartão', () => {
    expect(() => planPayCard(payCardSchema.parse({ cardId: 'bank', fromAccountId: 'wallet', date: '2026-12-15', amount: 1 }), catalog)).toThrow(/não é um cartão/)
    expect(() => planPayCard(payCardSchema.parse({ cardId: 'card', fromAccountId: 'card', date: '2026-12-15', amount: 1 }), catalog)).toThrow(/diferente do cartão/)
  })
})

describe('planUpdateRecurrence', () => {
  const rule: Recurrence = {
    id: 'r1', kind: 'expense', frequency: 'monthly', accountId: 'bank', toAccountId: null, categoryId: 'food',
    amountCents: 12_90, description: 'spotify', nextDate: '2027-01-02', endDate: null,
  }
  const edit = (over: Record<string, unknown> = {}) =>
    updateRecurrenceSchema.parse({ description: ' Spotify família ', amount: 19.9, nextDate: '2027-02-02', endDate: null, active: true, expectedUpdatedAt: 'T1', ...over })

  it('altera valor, descrição e datas; preserva conta, categoria e tipo', () => {
    const { recurrence, inactive } = planUpdateRecurrence(edit(), rule, 'T1')
    expect(recurrence).toMatchObject({ description: 'Spotify família', amountCents: 19_90, nextDate: '2027-02-02', accountId: 'bank', categoryId: 'food', kind: 'expense' })
    expect(inactive).toBe(false)
  })

  it('encerrar = desativar (active false)', () => {
    expect(planUpdateRecurrence(edit({ active: false }), rule, 'T1').inactive).toBe(true)
  })

  it('CONFLITO se o registro mudou; NotFound se não existe', () => {
    expect(() => planUpdateRecurrence(edit(), rule, 'T2-outra-gravacao')).toThrow(ConflictError)
    expect(() => planUpdateRecurrence(edit(), undefined, undefined)).toThrow(NotFoundError)
  })

  it('schema: término antes da próxima data só vale se estiver inativa; valor positivo', () => {
    expect(() => edit({ endDate: '2027-01-01' })).toThrow(/Termina antes/)
    expect(() => edit({ endDate: '2027-01-01', active: false })).not.toThrow()
    expect(() => edit({ amount: 0 })).toThrow(/positivo/)
  })
})

describe('câmbio (transferência entre moedas)', () => {
  const fx: Catalog = { ...catalog, accounts: [...catalog.accounts, acct('usd', 'investment', { currency: 'USD' }), acct('usd2', 'investment', { currency: 'USD' })] }
  const exchange = (over: Record<string, unknown> = {}) => parse({ kind: 'transfer', categoryId: null, accountId: 'bank', toAccountId: 'usd', amount: 5100, toAmount: 1000, ...over })

  it('guarda o que saiu e o que entrou, cada um na sua moeda', () => {
    const [t] = planCreate(exchange(), fx, deps).transactions
    expect(t).toMatchObject({ kind: 'transfer', amountCents: 510000, toAmountCents: 100000 })
  })

  it('sem o valor recebido é recusado, com as duas moedas na mensagem', () => {
    expect(() => planCreate(exchange({ toAmount: null }), fx, deps)).toThrow(/BRL.*USD/)
  })

  it('na mesma moeda o valor recebido é descartado', () => {
    const [t] = planCreate(exchange({ toAccountId: 'wallet' }), fx, deps).transactions
    expect(t!.toAmountCents).toBeUndefined()
    const [u] = planCreate(exchange({ accountId: 'usd', toAccountId: 'usd2' }), fx, deps).transactions
    expect(u!.toAmountCents).toBeUndefined()
  })

  it('câmbio não se repete; valor recebido fora de transferência é recusado pelo schema', () => {
    expect(() => planCreate(exchange({ repeatMonthly: true }), fx, deps)).toThrow(/não se repete/)
    expect(() => parse({ toAmount: 10 })).toThrow(/câmbio/)
  })

  it('editar mantém o câmbio coerente com as contas', () => {
    const existing: Transaction = { ...planCreate(exchange(), fx, deps).transactions[0]!, id: 'fx1' }
    const edit = (over: Record<string, unknown>) =>
      updateTransactionSchema.parse({ kind: 'transfer', date: '2026-12-20', accountId: 'bank', toAccountId: 'usd', amount: 5100, toAmount: 1000, ...over })
    expect(planUpdate('fx1', edit({ toAmount: 990 }), existing, undefined, fx).toAmountCents).toBe(99000)
    expect(planUpdate('fx1', edit({ toAccountId: 'wallet' }), existing, undefined, fx).toAmountCents).toBeUndefined()
  })
})
