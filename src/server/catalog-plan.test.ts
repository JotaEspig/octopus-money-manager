import { describe, expect, it } from 'vitest'
import type { Account, Category, Recurrence, Transaction } from '@/domain/types'
import { InputError, NotFoundError } from '@/lib/errors'
import { accountInputSchema, categoryInputSchema } from '@/lib/schemas'
import { decodeRecurrence, decodeTransaction, encodeRecurrence, encodeTransaction } from '@/sheets/codec'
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
    expect(c.transactions).toHaveLength(0)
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
  it('renomear reescreve TODOS os lançamentos e recorrências que citam a conta (origem e destino) e os débitos vinculados', () => {
    const c = planAccount(accountIn({ name: 'Itaú Personnalité' }), 'bank', state(), deps)
    expect(c.accounts.map((a) => a.id).sort()).toEqual(['bank', 'debit']) // a própria + o cartão de débito que a cita
    expect(c.transactions.map((t) => t.id).sort()).toEqual(['a', 'c']) // 'c' cita como DESTINO
    expect(c.recurrences.map((r) => r.id)).toEqual(['r'])
    expect(c.transactions.every((t) => t.id !== 'b' && t.id !== 'd')).toBe(true)
  })

  it('só arquivar/desarquivar NÃO reescreve nada além da conta', () => {
    const c = planAccount(accountIn({ name: 'Itaú', archived: true }), 'bank', state(), deps)
    expect(c.transactions).toHaveLength(0)
    expect(c.recurrences).toHaveLength(0)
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

  it('renomear a MÃE reescreve os lançamentos dela e das filhas, e as linhas das filhas ("Categoria pai")', () => {
    const c = planCategory(categoryIn({ name: 'Alimentação' }), 'food', state(), deps)
    expect(c.transactions.map((t) => t.id).sort()).toEqual(['a', 'b']) // 'a' é da filha Lunch, 'b' da própria mãe
    expect(c.recurrences.map((r) => r.id)).toEqual(['r']) // a recorrência é da filha
    expect(c.categories.map((x) => x.id).sort()).toEqual(['food', 'lunch'])
  })

  it('renomear a FILHA reescreve só os lançamentos dela', () => {
    const c = planCategory(categoryIn({ name: 'Almoço', parentId: 'food' }), 'lunch', state(), deps)
    expect(c.transactions.map((t) => t.id)).toEqual(['a'])
    expect(c.categories.map((x) => x.id)).toEqual(['lunch'])
  })

  it('mover a filha para outra mãe reescreve os lançamentos dela', () => {
    const c = planCategory(categoryIn({ name: 'Lunch', parentId: 'fun' }), 'lunch', state(), deps)
    expect(c.transactions.map((t) => t.id)).toEqual(['a'])
  })

  it('categoria com subcategorias não vira subcategoria', () => {
    expect(() => planCategory(categoryIn({ name: 'Food', parentId: 'fun' }), 'food', state(), deps)).toThrow(/tem subcategorias/)
  })

  it('arquivar não reescreve lançamentos', () => {
    const c = planCategory(categoryIn({ name: 'Fun', archived: true }), 'fun', state(), deps)
    expect(c.transactions).toHaveLength(0)
    expect(c.archivedCategoryIds.has('fun')).toBe(true)
  })
})

describe('a cascata é COMPLETA: depois do renome, toda linha decodifica contra o catálogo novo', () => {
  /** Escreve cada lançamento: os reescritos com o catálogo NOVO, os demais como estavam (catálogo antigo). */
  function rowsAfter(change: ReturnType<typeof planAccount>, st: CatalogState, newAccounts: Account[], newCategories: Category[]) {
    const rewritten = new Map(change.transactions.map((t) => [t.id, t]))
    const rows = st.transactions.map((t) =>
      rewritten.has(t.id)
        ? encodeTransaction(rewritten.get(t.id)!, { accounts: newAccounts, categories: newCategories }, { updatedAt: 'T' })
        : encodeTransaction(t, { accounts: st.accounts, categories: st.categories }, { updatedAt: 'T' }),
    )
    const recRewritten = new Map(change.recurrences.map((r) => [r.id, r]))
    const recRows = st.recurrences.map((r) =>
      recRewritten.has(r.id)
        ? encodeRecurrence(recRewritten.get(r.id)!, { accounts: newAccounts, categories: newCategories }, { updatedAt: 'T' })
        : encodeRecurrence(r, { accounts: st.accounts, categories: st.categories }, { updatedAt: 'T' }),
    )
    return { rows, recRows }
  }

  it('renomear conta', () => {
    const st = state()
    const change = planAccount(accountIn({ name: 'Banco Novo' }), 'bank', st, deps)
    const accounts = applyToCatalog(st.accounts, change.accounts)
    const { rows, recRows } = rowsAfter(change, st, accounts, [...st.categories])
    for (const r of rows) expect(decodeTransaction(r, { accounts, categories: st.categories }).errors).toEqual([])
    for (const r of recRows) expect(decodeRecurrence(r, { accounts, categories: st.categories }).errors).toEqual([])
  })

  it('SEM a cascata os lançamentos quebrariam (prova de que o teste detecta o problema)', () => {
    const st = state()
    const change = planAccount(accountIn({ name: 'Banco Novo' }), 'bank', st, deps)
    const accounts = applyToCatalog(st.accounts, change.accounts)
    const stale = encodeTransaction(st.transactions[0]!, { accounts: st.accounts, categories: st.categories }, { updatedAt: 'T' }) // não reescrita
    expect(decodeTransaction(stale, { accounts, categories: st.categories }).errors.join()).toMatch(/Conta "Itaú" não existe/)
  })

  it('renomear categoria-mãe (afeta as filhas) e mover filha', () => {
    const st = state()
    const rename = planCategory(categoryIn({ name: 'Alimentação' }), 'food', st, deps)
    const cats = applyToCatalog(st.categories, rename.categories)
    const { rows, recRows } = rowsAfter(rename, st, [...st.accounts], cats)
    for (const r of rows) expect(decodeTransaction(r, { accounts: st.accounts, categories: cats }).errors).toEqual([])
    for (const r of recRows) expect(decodeRecurrence(r, { accounts: st.accounts, categories: cats }).errors).toEqual([])

    const move = planCategory(categoryIn({ name: 'Lunch', parentId: 'fun' }), 'lunch', st, deps)
    const cats2 = applyToCatalog(st.categories, move.categories)
    const moved = rowsAfter(move, st, [...st.accounts], cats2)
    for (const r of moved.rows) expect(decodeTransaction(r, { accounts: st.accounts, categories: cats2 }).errors).toEqual([])
  })
})

describe('applyToCatalog', () => {
  it('substitui por id e acrescenta o que é novo, preservando a ordem', () => {
    const list = [{ id: 'a', v: 1 }, { id: 'b', v: 2 }]
    expect(applyToCatalog(list, [{ id: 'b', v: 9 }, { id: 'c', v: 3 }])).toEqual([{ id: 'a', v: 1 }, { id: 'b', v: 9 }, { id: 'c', v: 3 }])
  })
})
