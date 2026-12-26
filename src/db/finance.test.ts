import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Account, Category, Recurrence, Transaction } from '@/domain/types'
import { openTestDb, type OpenDb } from './client'
import { deleteTransaction, ensureUser, inTransaction, readFinance, saveAccounts, saveCategories, saveRecurrences, saveTransactions } from './finance'

const acct = (id: string, extra: Partial<Account> = {}): Account => ({
  id, name: id, kind: 'account', groupName: 'Contas', closingDay: null, dueDay: null, linkedAccountId: null, order: 0, currency: 'BRL', ...extra,
})
const cat = (id: string, type: Category['type'] = 'expense', parentId: string | null = null): Category => ({ id, name: id, type, parentId, order: 0 })
const tx = (id: string, extra: Partial<Transaction> = {}): Transaction => ({
  id, kind: 'expense', date: '2026-12-10', accountId: 'bank', toAccountId: null, categoryId: 'food', amountCents: 1000, description: '',
  tags: [], installment: null, recurrenceId: null, excludeFromReports: false, sourceUids: [], ...extra,
})
const rec: Recurrence = {
  id: 'r1', kind: 'expense', frequency: 'monthly', accountId: 'bank', toAccountId: null, categoryId: 'food', amountCents: 1290, description: 'spotify', nextDate: '2027-01-02', endDate: null,
}

const T1 = '2026-12-26T10:00:00.000Z'
const T2 = '2026-12-26T11:00:00.000Z'

let conn: OpenDb
beforeEach(async () => {
  conn = await openTestDb()
  await ensureUser(conn.db, { id: 'u1', email: 'a@b.c' })
  await ensureUser(conn.db, { id: 'u2', email: 'd@e.f' })
})
afterEach(() => conn.client.close())

async function seed(userId = 'u1') {
  await inTransaction(conn.db, async (t) => {
    // Cartão de débito antes da conta a que ele se liga: a FK adiada deixa.
    await saveAccounts(t, userId, [acct('debit', { kind: 'debit_card', linkedAccountId: 'bank' }), acct('bank'), acct('card', { kind: 'credit_card', closingDay: 8, dueDay: 15 })], new Set(), T1)
    await saveCategories(t, userId, [cat('lunch', 'expense', 'food'), cat('food'), cat('salary', 'income')], new Set(), T1)
    await saveRecurrences(t, userId, [rec], new Set(), T1)
  })
}

describe('finanças no banco', () => {
  it('ida e volta preserva contas, categorias e recorrências', async () => {
    await seed()
    const data = await readFinance(conn.db, 'u1')
    expect(data.accounts.map((a) => a.id).sort()).toEqual(['bank', 'card', 'debit'])
    expect(data.accounts.find((a) => a.id === 'debit')).toEqual(acct('debit', { kind: 'debit_card', linkedAccountId: 'bank' }))
    expect(data.accounts.find((a) => a.id === 'card')).toMatchObject({ closingDay: 8, dueDay: 15 })
    expect(data.categories.find((c) => c.id === 'lunch')).toEqual(cat('lunch', 'expense', 'food'))
    expect(data.recurrences).toEqual([rec])
    expect(data.stamps.get('r1')).toBe(T1)
    expect(data.issues).toEqual([])
  })

  it('lançamento com parcela, tags e origens', async () => {
    await seed()
    const t = tx('t1', {
      tags: ['viagem', 'viagem', 'praia'],
      installment: { groupId: 'g1', number: 2, total: 10 },
      sourceUids: ['uid-a'],
      excludeFromReports: true,
      recurrenceId: 'r1',
    })
    await saveTransactions(conn.db, 'u1', [t, tx('t2', { kind: 'transfer', toAccountId: 'card', categoryId: null })], T1)
    const data = await readFinance(conn.db, 'u1')
    const read = data.transactions.find((x) => x.id === 't1')!
    // Tag repetida vira uma só; a ordem não é garantida.
    expect({ ...read, tags: [...read.tags].sort() }).toEqual({ ...t, tags: ['praia', 'viagem'] })
    expect(data.transactions.find((x) => x.id === 't2')).toMatchObject({ kind: 'transfer', toAccountId: 'card', categoryId: null })
  })

  it('editar substitui tags, acumula origens e carimba de novo', async () => {
    await seed()
    await saveTransactions(conn.db, 'u1', [tx('t1', { tags: ['a'], sourceUids: ['x'] })], T1)
    await saveTransactions(conn.db, 'u1', [tx('t1', { tags: ['b'], sourceUids: ['y'], amountCents: 2000 })], T2)
    const t = (await readFinance(conn.db, 'u1')).transactions[0]!
    expect(t.tags).toEqual(['b'])
    expect(t.sourceUids.sort()).toEqual(['x', 'y'])
    expect(t.amountCents).toBe(2000)
    expect((await readFinance(conn.db, 'u1')).stamps.get('t1')).toBe(T2)
  })

  it('exclusão é lógica e regravar o lançamento o traz de volta', async () => {
    await seed()
    await saveTransactions(conn.db, 'u1', [tx('t1')], T1)
    expect(await deleteTransaction(conn.db, 'u1', 't1', T2)).toBe(true)
    expect(await deleteTransaction(conn.db, 'u1', 't1', T2)).toBe(false)
    expect(await deleteTransaction(conn.db, 'u1', 'nao-existe', T2)).toBe(false)
    expect((await readFinance(conn.db, 'u1')).transactions).toEqual([])
    await saveTransactions(conn.db, 'u1', [tx('t1')], T2)
    expect((await readFinance(conn.db, 'u1')).transactions.map((t) => t.id)).toEqual(['t1'])
  })

  it('arquivar guarda a primeira data; desarquivar zera', async () => {
    await seed()
    await saveAccounts(conn.db, 'u1', [acct('bank')], new Set(['bank']), T1)
    await saveAccounts(conn.db, 'u1', [acct('bank', { name: 'Banco' })], new Set(['bank']), T2)
    const archived = await conn.client.execute("select archived_at from accounts where id = 'bank'")
    expect(archived.rows[0]!.archived_at).toBe(T1)
    expect((await readFinance(conn.db, 'u1')).archivedAccountIds).toEqual(new Set(['bank']))
    await saveAccounts(conn.db, 'u1', [acct('bank')], new Set(), T2)
    expect((await readFinance(conn.db, 'u1')).archivedAccountIds.size).toBe(0)
  })

  it('recorrência desativada vira inactiveRecurrenceIds', async () => {
    await seed()
    await saveRecurrences(conn.db, 'u1', [rec], new Set(['r1']), T2)
    expect((await readFinance(conn.db, 'u1')).inactiveRecurrenceIds).toEqual(new Set(['r1']))
  })

  it('chave estrangeira recusa conta inexistente', async () => {
    await seed()
    await expect(saveTransactions(conn.db, 'u1', [tx('t1', { accountId: 'fantasma' })], T1)).rejects.toThrow()
  })

  it('o mesmo id em usuários diferentes não se mistura', async () => {
    await seed('u1')
    await seed('u2')
    await saveTransactions(conn.db, 'u1', [tx('t1', { amountCents: 111 })], T1)
    await saveTransactions(conn.db, 'u2', [tx('t1', { amountCents: 222 })], T1)
    expect((await readFinance(conn.db, 'u1')).transactions[0]!.amountCents).toBe(111)
    expect((await readFinance(conn.db, 'u2')).transactions[0]!.amountCents).toBe(222)
  })

  it('grava em lotes acima do limite de parâmetros do SQLite', async () => {
    await seed()
    const many = Array.from({ length: 1500 }, (_, i) => tx(`t${i}`, { tags: ['x'], sourceUids: [`s${i}`] }))
    await saveTransactions(conn.db, 'u1', many, T1)
    expect((await readFinance(conn.db, 'u1')).transactions).toHaveLength(1500)
  })
})
