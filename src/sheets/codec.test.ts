import { describe, expect, it } from 'vitest'
import type { Account, Category, Transaction } from '@/domain/types'
import {
  decodeAccount,
  decodeCategory,
  decodeTransaction,
  encodeAccount,
  encodeCategory,
  encodeTransaction,
  escapeSheetsFormula,
  isBlankRow,
  parseSheetDate,
  type Catalog,
} from './codec'
import { TRANSACTIONS_SHEET, columnIndex } from './schema'

const account = (id: string, name: string, extra: Partial<Account> = {}): Account => ({
  id,
  name,
  kind: 'account',
  groupName: 'Accounts',
  closingDay: null,
  dueDay: null,
  linkedAccountId: null,
  order: 1,
  currency: 'BRL',
  ...extra,
})
const category = (id: string, name: string, type: Category['type'], parentId: string | null = null): Category => ({
  id,
  name,
  type,
  parentId,
  order: 1,
})

const catalog: Catalog = {
  accounts: [account('a1', 'Itaú'), account('a2', 'Cartão Itaú', { kind: 'credit_card', closingDay: 8, dueDay: 15 })],
  categories: [
    category('c-food', 'Food', 'expense'),
    category('c-lunch', 'Lunch', 'expense', 'c-food'),
    category('c-other-in', 'Other', 'income'),
    category('c-other-out', 'Other', 'expense'),
    category('c-sal', 'Salary', 'income'),
  ],
}

const base: Transaction = {
  id: 't1',
  kind: 'expense',
  date: '2026-03-08',
  accountId: 'a2',
  toAccountId: null,
  categoryId: 'c-lunch',
  amountCents: 25_90,
  description: 'almoço',
  tags: ['viagem', 'trabalho'],
  installment: { groupId: 'g1', number: 2, total: 5 },
  recurrenceId: 'r1',
  excludeFromReports: false,
  sourceUids: ['u1', 'u2'],
}
const NOW = '2026-12-20T12:00:00.000Z'

/** Monta uma linha crua a partir de campos por chave — simula edição manual. */
function row(fields: Record<string, unknown>): unknown[] {
  const cells: unknown[] = Array(TRANSACTIONS_SHEET.writableColumns).fill('')
  for (const [k, v] of Object.entries(fields)) cells[columnIndex(TRANSACTIONS_SHEET, k)] = v
  return cells
}

describe('lançamento: ida e volta', () => {
  it('encode → decode devolve o mesmo lançamento', () => {
    const cells = encodeTransaction(base, catalog, { updatedAt: NOW })
    expect(cells).toHaveLength(TRANSACTIONS_SHEET.writableColumns)
    expect(decodeTransaction(cells, catalog)).toEqual({ value: base, errors: [], inactive: false, updatedAt: NOW })
  })

  it('escreve nomes e valor em reais, não ids/centavos', () => {
    const cells = encodeTransaction(base, catalog, { updatedAt: NOW })
    expect(cells[columnIndex(TRANSACTIONS_SHEET, 'account')]).toBe('Cartão Itaú')
    expect(cells[columnIndex(TRANSACTIONS_SHEET, 'category')]).toBe('Food')
    expect(cells[columnIndex(TRANSACTIONS_SHEET, 'subcategory')]).toBe('Lunch')
    expect(cells[columnIndex(TRANSACTIONS_SHEET, 'amount')]).toBe(25.9)
    expect(cells[columnIndex(TRANSACTIONS_SHEET, 'kind')]).toBe('Despesa')
  })

  it('parcela vai em duas colunas numéricas (nunca "2/5", que vira data)', () => {
    const cells = encodeTransaction(base, catalog, { updatedAt: NOW })
    expect(cells[columnIndex(TRANSACTIONS_SHEET, 'installmentNumber')]).toBe(2)
    expect(cells[columnIndex(TRANSACTIONS_SHEET, 'installmentTotal')]).toBe(5)
  })

  it('transferência e ajuste (com sinal)', () => {
    const transfer: Transaction = { ...base, id: 't2', kind: 'transfer', accountId: 'a1', toAccountId: 'a2', categoryId: null, installment: null, recurrenceId: null }
    expect(decodeTransaction(encodeTransaction(transfer, catalog, { updatedAt: NOW }), catalog).value).toEqual(transfer)
    const adj: Transaction = { ...transfer, id: 't3', kind: 'adjustment', toAccountId: null, amountCents: -18_27 }
    expect(decodeTransaction(encodeTransaction(adj, catalog, { updatedAt: NOW }), catalog).value).toEqual(adj)
  })

  it('"Other" existe em receita e despesa: o tipo do lançamento desambigua', () => {
    const out = { ...base, id: 'o1', categoryId: 'c-other-out', installment: null }
    const inn: Transaction = { ...out, id: 'o2', kind: 'income', categoryId: 'c-other-in' }
    expect(decodeTransaction(encodeTransaction(out, catalog, { updatedAt: NOW }), catalog).value?.categoryId).toBe('c-other-out')
    expect(decodeTransaction(encodeTransaction(inn, catalog, { updatedAt: NOW }), catalog).value?.categoryId).toBe('c-other-in')
  })

  it('lançamento excluído vira inativo sem erro, mesmo com lixo na linha', () => {
    const r = row({ id: 't9', deleted: true, date: 'lixo' })
    expect(decodeTransaction(r, catalog)).toEqual({ value: null, errors: [], inactive: true })
  })
})

describe('lançamento digitado à mão', () => {
  const good = { id: 'm1', date: '08/03/2026', kind: 'despesa', account: 'itau', category: 'food', subcategory: 'LUNCH', amount: '1.234,56' }

  it('aceita data BR, tipo/conta/categoria sem caixa nem acento e valor em texto BR', () => {
    const d = decodeTransaction(row(good), catalog)
    expect(d.errors).toEqual([])
    expect(d.value).toMatchObject({ date: '2026-03-08', kind: 'expense', accountId: 'a1', categoryId: 'c-lunch', amountCents: 123_456 })
  })

  it('aceita data como serial do Sheets', () => {
    // 46089 = 2026-03-08
    expect(parseSheetDate(46089)).toBe('2026-03-08')
    expect(decodeTransaction(row({ ...good, date: 46089 }), catalog).value?.date).toBe('2026-03-08')
  })

  it('rejeita data impossível (31/02) e texto', () => {
    expect(parseSheetDate('31/02/2026')).toBeNull()
    expect(parseSheetDate('ontem')).toBeNull()
  })

  it('acumula TODOS os erros de uma linha, sem lançar', () => {
    const d = decodeTransaction(row({ date: 'x', kind: 'gasto', account: 'Nubank', amount: 'abc' }), catalog)
    expect(d.value).toBeNull()
    expect(d.errors.join('\n')).toMatch(/sem ID/)
    expect(d.errors.join('\n')).toMatch(/Data inválida/)
    expect(d.errors.join('\n')).toMatch(/Tipo inválido/)
    expect(d.errors.join('\n')).toMatch(/Conta "Nubank" não existe/)
    expect(d.errors.join('\n')).toMatch(/Valor inválido/)
  })

  it('transferência exige destino diferente da origem', () => {
    const base2 = { id: 'm2', date: '2026-03-08', kind: 'Transferência', account: 'Itaú', amount: 10 }
    expect(decodeTransaction(row(base2), catalog).errors.join()).toMatch(/destino/)
    expect(decodeTransaction(row({ ...base2, toAccount: 'Itaú' }), catalog).errors.join()).toMatch(/mesma conta/)
  })

  it('valor negativo só vale em ajuste', () => {
    expect(decodeTransaction(row({ ...good, amount: -5 }), catalog).errors.join()).toMatch(/positivo/)
    expect(decodeTransaction(row({ id: 'm3', date: '2026-03-08', kind: 'Ajuste', account: 'Itaú', amount: -5 }), catalog).errors).toEqual([])
  })

  it('subcategoria inexistente e parcela incoerente', () => {
    expect(decodeTransaction(row({ ...good, subcategory: 'Jantar' }), catalog).errors.join()).toMatch(/Subcategoria "Jantar"/)
    expect(decodeTransaction(row({ ...good, installmentNumber: 6, installmentTotal: 5 }), catalog).errors.join()).toMatch(/Parcela inválida/)
    expect(decodeTransaction(row({ ...good, installmentNumber: 2 }), catalog).errors.join()).toMatch(/Parcela inválida/)
  })

  it('parcela digitada sem grupo usa o próprio id como grupo', () => {
    const d = decodeTransaction(row({ ...good, installmentNumber: 1, installmentTotal: 3 }), catalog)
    expect(d.value?.installment).toEqual({ groupId: 'm1', number: 1, total: 3 })
  })
})

describe('escapeSheetsFormula', () => {
  it('protege texto que viraria fórmula, e só ele', () => {
    expect(escapeSheetsFormula('=SOMA(A1)')).toBe("'=SOMA(A1)")
    expect(escapeSheetsFormula('-cancelado')).toBe("'-cancelado")
    expect(escapeSheetsFormula('+55 11')).toBe("'+55 11")
    expect(escapeSheetsFormula('@fulano')).toBe("'@fulano")
    expect(escapeSheetsFormula('almoço')).toBe('almoço')
  })

  it('descrição maliciosa é neutralizada na escrita', () => {
    const cells = encodeTransaction({ ...base, description: '=IMPORTXML("http://x")' }, catalog, { updatedAt: NOW })
    expect(cells[columnIndex(TRANSACTIONS_SHEET, 'description')]).toBe(`'=IMPORTXML("http://x")`)
  })
})

describe('contas e categorias', () => {
  it('conta: ida e volta, cartão exige fechamento/vencimento', () => {
    const card = catalog.accounts[1] as Account
    const d = decodeAccount(encodeAccount(card, catalog.accounts), catalog.accounts)
    expect(d).toEqual({ value: card, errors: [], inactive: false })

    const bad = encodeAccount({ ...card, closingDay: null }, catalog.accounts)
    expect(decodeAccount(bad, catalog.accounts).errors.join()).toMatch(/Fecha dia/)
  })

  it('conta arquivada é inativa', () => {
    const a = catalog.accounts[0] as Account
    expect(decodeAccount(encodeAccount(a, catalog.accounts, true), catalog.accounts).inactive).toBe(true)
  })

  it('cartão de débito aponta a conta pelo nome', () => {
    const debit = account('a3', 'Débito Itaú', { kind: 'debit_card', linkedAccountId: 'a1' })
    const all = [...catalog.accounts, debit]
    expect(decodeAccount(encodeAccount(debit, all), all).value?.linkedAccountId).toBe('a1')
  })

  it('categoria: pai por nome, respeitando o tipo', () => {
    const lunch = catalog.categories[1] as Category
    expect(decodeCategory(encodeCategory(lunch, catalog.categories), catalog.categories)).toEqual({ value: lunch, errors: [], inactive: false })
  })
})

describe('isBlankRow', () => {
  it('linha com só FALSE de caixa de seleção é vazia (regressão: 7996 falsos problemas)', () => {
    expect(isBlankRow(['', '', false, undefined, null, '  '])).toBe(true)
  })
  it('qualquer conteúdo real a torna não vazia — inclusive um TRUE ou um 0', () => {
    expect(isBlankRow(['', '', true])).toBe(false)
    expect(isBlankRow(['', 0])).toBe(false)
    expect(isBlankRow(['', 'Itaú'])).toBe(false)
  })
})
