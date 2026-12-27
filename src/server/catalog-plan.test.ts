import { describe, expect, it } from 'vitest'
import type { Account, Category, Recurrence, Transaction } from '@/domain/types'
import { InputError, NotFoundError } from '@/lib/errors'
import { accountInputSchema, categoryInputSchema } from '@/lib/schemas'
import { applyToCatalog, planAccount, planCategory, type CatalogState } from './catalog-plan'

const acct = (id: string, name: string, extra: Partial<Account> = {}): Account => ({
  id, name, kind: 'account', groupName: 'Conta corrente', closingDay: null, dueDay: null, linkedAccountId: null, order: 1, currency: 'BRL', ...extra,
})
const cat = (id: string, name: string, type: Category['type'], parentId: string | null = null, order = 1): Category => ({ id, name, type, parentId, order })

let n = 0
const tx = (over: Partial<Transaction>): Transaction => ({
  id: `t${++n}`, kind: 'expense', date: '2026-12-01', accountId: 'bank', toAccountId: null, categoryId: null, amountCents: 10_00, description: '',
  tags: [], installment: null, recurrenceId: null, excludeFromReports: false, sourceUids: [], ...over,
})

const state = (over: Partial<CatalogState> = {}): CatalogState => ({
  accounts: [acct('bank', 'Itaú', { order: 1 }), acct('wallet', 'Carteira', { order: 2 }), acct('debit', 'Débito Itaú', { kind: 'debit_card', linkedAccountId: 'bank', order: 3 })],
  categories: [cat('food', 'Food', 'expense', null, 1), cat('lunch', 'Lunch', 'expense', 'food', 2), cat('fun', 'Fun', 'expense', null, 3), cat('sal', 'Salary', 'income', null, 4), cat('misc-in', 'Other', 'income', null, 5), cat('misc-out', 'Other', 'expense', null, 6)],
  transactions: [
    tx({ id: 'a', accountId: 'bank', categoryId: 'lunch' }),
    tx({ id: 'b', accountId: 'wallet', categoryId: 'food' }),
    tx({ id: 'c', kind: 'transfer', accountId: 'wallet', toAccountId: 'bank' }),
    tx({ id: 'd', accountId: 'wallet', categoryId: 'fun' }),
  ],
  recurrences: [{ id: 'r', kind: 'expense', frequency: 'monthly', accountId: 'bank', toAccountId: null, categoryId: 'lunch', amountCents: 5_00, description: 'x', nextDate: '2027-01-01', endDate: null }],
  archivedAccountIds: new Set(),
  archivedCategoryIds: new Set(),
  ...over,
})
const deps = { newId: () => `new-${++n}`, today: '2026-12-25' }
const accountIn = (over: Record<string, unknown> = {}) => accountInputSchema.parse({ name: 'Nubank', kind: 'account', ...over })
const categoryIn = (over: Record<string, unknown> = {}) => categoryInputSchema.parse({ name: 'Pets', type: 'expense', ...over })

describe('schemas de cadastro', () => {
  it('cartão de crédito exige fechamento e vencimento (1 a 31)', () => {
    expect(() => accountIn({ kind: 'credit_card' })).toThrow(/fechamento/)
    expect(() => accountIn({ kind: 'credit_card', closingDay: 32, dueDay: 5 })).toThrow()
    expect(accountIn({ kind: 'credit_card', closingDay: 8, dueDay: 15 }).dueDay).toBe(15)
  })
  it('nome obrigatório e aparado', () => {
    expect(() => accountIn({ name: '   ' })).toThrow(/nome/i)
    expect(accountIn({ name: '  Nubank  ' }).name).toBe('Nubank')
  })
})

describe('planAccount — criar', () => {
  it('conta nova: id próprio, ordem depois da última, grupo pelo tipo, sem cascata', () => {
    const c = planAccount(accountIn(), null, state(), deps)
    expect(c.accounts).toHaveLength(1)
    expect(c.accounts[0]).toMatchObject({ name: 'Nubank', kind: 'account', order: 4, currency: 'BRL', groupName: 'Conta corrente' })
    expect(c.newTransactions).toHaveLength(0)
  })

  it('saldo inicial vira um AJUSTE de saldo na data de hoje (não receita)', () => {
    const c = planAccount(accountIn({ initialBalance: 1500.5 }), null, state(), deps)
    expect(c.newTransactions).toHaveLength(1)
    expect(c.newTransactions[0]).toMatchObject({ kind: 'adjustment', amountCents: 1500_50, date: '2026-12-25', accountId: c.accounts[0]?.id, description: 'Saldo inicial' })
  })

  it('nome repetido é recusado sem diferenciar caixa nem acento', () => {
    expect(() => planAccount(accountIn({ name: 'itau' }), null, state(), deps)).toThrow(InputError)
    expect(() => planAccount(accountIn({ name: 'ITAÚ' }), null, state(), deps)).toThrow(/Já existe/)
  })

  it('cartão de crédito guarda fechamento/vencimento; outros tipos descartam', () => {
    const cc = planAccount(accountIn({ kind: 'credit_card', closingDay: 8, dueDay: 15 }), null, state(), deps).accounts[0]
    expect(cc).toMatchObject({ kind: 'credit_card', closingDay: 8, dueDay: 15 })
    const plain = planAccount(accountIn({ closingDay: 8, dueDay: 15 }), null, state(), deps).accounts[0]
    expect(plain).toMatchObject({ closingDay: null, dueDay: null })
  })

  it('cartão de débito só vincula a uma conta que existe e que não é cartão', () => {
    expect(planAccount(accountIn({ kind: 'debit_card', linkedAccountId: 'bank' }), null, state(), deps).accounts[0]?.linkedAccountId).toBe('bank')
    expect(() => planAccount(accountIn({ kind: 'debit_card', linkedAccountId: 'ghost' }), null, state(), deps)).toThrow(/não existe/)
    expect(() => planAccount(accountIn({ kind: 'debit_card', linkedAccountId: 'debit' }), null, state(), deps)).toThrow(/não a outro cartão/)
  })
})

describe('planAccount — editar e renomear', () => {
  it('renomear grava só a própria conta (lançamentos citam por ID)', () => {
    const c = planAccount(accountIn({ name: 'Itaú Personnalité' }), 'bank', state(), deps)
    expect(c.accounts.map((a) => a.id)).toEqual(['bank'])
    expect(c.accounts[0]!.name).toBe('Itaú Personnalité')
    expect(c.newTransactions).toHaveLength(0)
  })

  it('só arquivar/desarquivar NÃO reescreve nada além da conta', () => {
    const c = planAccount(accountIn({ name: 'Itaú', archived: true }), 'bank', state(), deps)
    expect(c.accounts.map((a) => a.id)).toEqual(['bank'])
    expect(c.archivedAccountIds.has('bank')).toBe(true)
    const back = planAccount(accountIn({ name: 'Itaú', archived: false }), 'bank', state({ archivedAccountIds: new Set(['bank']) }), deps)
    expect(back.archivedAccountIds.has('bank')).toBe(false)
  })

  it('manter o próprio nome não é conflito; conta inexistente dá NotFound', () => {
    expect(() => planAccount(accountIn({ name: 'Itaú' }), 'bank', state(), deps)).not.toThrow()
    expect(() => planAccount(accountIn(), 'ghost', state(), deps)).toThrow(NotFoundError)
  })

  it('não vincula uma conta a ela mesma', () => {
    expect(() => planAccount(accountIn({ name: 'Débito Itaú', kind: 'debit_card', linkedAccountId: 'debit' }), 'debit', state(), deps)).toThrow(/ela mesma/)
  })
})

describe('planCategory', () => {
  it('cria principal e subcategoria; ordem depois da última', () => {
    expect(planCategory(categoryIn(), null, state(), deps).categories[0]).toMatchObject({ name: 'Pets', parentId: null, order: 7 })
    expect(planCategory(categoryIn({ name: 'Dinner', parentId: 'food' }), null, state(), deps).categories[0]).toMatchObject({ parentId: 'food' })
  })

  it('nome único entre irmãs do MESMO tipo; mesmo nome em outro tipo ou outra mãe é permitido', () => {
    expect(() => planCategory(categoryIn({ name: 'food' }), null, state(), deps)).toThrow(/Já existe/)
    expect(() => planCategory(categoryIn({ name: 'Other' }), null, state(), deps)).toThrow(/Já existe/) // já há "Other" de despesa
    expect(() => planCategory(categoryIn({ name: 'Salary', type: 'expense' }), null, state(), deps)).not.toThrow() // existe só como receita
    expect(() => planCategory(categoryIn({ name: 'Lunch', parentId: 'fun' }), null, state(), deps)).not.toThrow() // outra mãe
  })

  it('só dois níveis, mãe do mesmo tipo', () => {
    expect(() => planCategory(categoryIn({ name: 'X', parentId: 'lunch' }), null, state(), deps)).toThrow(/dois níveis/)
    expect(() => planCategory(categoryIn({ name: 'X', parentId: 'sal' }), null, state(), deps)).toThrow(/mesmo tipo/)
    expect(() => planCategory(categoryIn({ name: 'X', parentId: 'ghost' }), null, state(), deps)).toThrow(/não existe mais/)
  })

  it('não muda o tipo de uma categoria existente', () => {
    expect(() => planCategory(categoryIn({ name: 'Food', type: 'income' }), 'food', state(), deps)).toThrow(/mudar o tipo/)
  })

  it('renomear ou mover grava só a própria categoria (lançamentos citam por ID)', () => {
    expect(planCategory(categoryIn({ name: 'Alimentação' }), 'food', state(), deps).categories.map((x) => x.id)).toEqual(['food'])
    const moved = planCategory(categoryIn({ name: 'Lunch', parentId: 'fun' }), 'lunch', state(), deps)
    expect(moved.categories).toEqual([expect.objectContaining({ id: 'lunch', parentId: 'fun' })])
  })

  it('categoria com subcategorias não vira subcategoria', () => {
    expect(() => planCategory(categoryIn({ name: 'Food', parentId: 'fun' }), 'food', state(), deps)).toThrow(/tem subcategorias/)
  })

  it('arquivar não reescreve lançamentos', () => {
    const c = planCategory(categoryIn({ name: 'Fun', archived: true }), 'fun', state(), deps)
    expect(c.newTransactions).toHaveLength(0)
    expect(c.archivedCategoryIds.has('fun')).toBe(true)
  })
})

describe('applyToCatalog', () => {
  it('substitui por id e acrescenta o que é novo, preservando a ordem', () => {
    const list = [{ id: 'a', v: 1 }, { id: 'b', v: 2 }]
    expect(applyToCatalog(list, [{ id: 'b', v: 9 }, { id: 'c', v: 3 }])).toEqual([{ id: 'a', v: 1 }, { id: 'b', v: 9 }, { id: 'c', v: 3 }])
  })
})

describe('planAccount — moeda', () => {
  it('nasce na moeda escolhida (padrão real)', () => {
    expect(planAccount(accountIn({ currency: 'USD', kind: 'investment' }), null, state(), deps).accounts[0]?.currency).toBe('USD')
    expect(planAccount(accountIn(), null, state(), deps).accounts[0]?.currency).toBe('BRL')
  })

  it('só muda enquanto a conta não tem lançamento próprio; operações da carteira não contam', () => {
    expect(() => planAccount(accountIn({ name: 'Itaú', currency: 'USD' }), 'bank', state(), deps)).toThrow(/não muda mais/)
    const s = state({ accounts: [...state().accounts, acct('corretora', 'Corretora', { kind: 'investment' })], transactions: [tx({ id: 'trade:1', kind: 'adjustment', accountId: 'corretora', tradeId: '1' })] })
    expect(planAccount(accountIn({ name: 'Corretora', kind: 'investment', currency: 'USD' }), 'corretora', s, deps).accounts[0]?.currency).toBe('USD')
  })

  it('editar sem informar a moeda mantém a atual; cartão só em real', () => {
    const s = state({ accounts: [...state().accounts, acct('usd', 'Avenue', { kind: 'investment', currency: 'USD' })] })
    expect(planAccount(accountIn({ name: 'Avenue', kind: 'investment' }), 'usd', s, deps).accounts[0]?.currency).toBe('USD')
    expect(() => accountIn({ kind: 'credit_card', closingDay: 1, dueDay: 5, currency: 'USD' })).toThrow(/Cartão só em reais/)
  })
})
