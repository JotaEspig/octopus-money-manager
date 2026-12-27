import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openTestDb, type OpenDb } from '@/db/client'
import { deleteTransaction, ensureUser, inTransaction, readFinance, saveAccounts, saveCategories, saveTransactions } from '@/db/finance'
import { readInvestments, saveAssets, saveTargets, saveTrades } from '@/db/investments'
import { buildBackup, decodeBackup, encodeBackup, restoreBackup, summarize } from './backup'
import { filesToDelete } from './retention'

const T = '2026-12-01T00:00:00.000Z'
let conn: OpenDb
beforeEach(async () => {
  conn = await openTestDb()
  await ensureUser(conn.db, { id: 'u1', email: 'a@b.c' })
  await ensureUser(conn.db, { id: 'u2', email: 'd@e.f' })
  await inTransaction(conn.db, async (t) => {
    await saveAccounts(t, 'u1', [{ id: 'bank', name: 'Banco', kind: 'account', groupName: '', closingDay: null, dueDay: null, linkedAccountId: null, order: 0, currency: 'BRL' }], new Set(['bank']), T)
    await saveCategories(t, 'u1', [{ id: 'food', name: 'Comida', type: 'expense', parentId: null, order: 0 }], new Set(), T)
    await saveTransactions(t, 'u1', [
      { id: 't1', kind: 'expense', date: '2026-12-10', accountId: 'bank', toAccountId: null, categoryId: 'food', amountCents: 1234, description: 'x', tags: ['a'], installment: null, recurrenceId: null, excludeFromReports: false, sourceUids: ['uid1'] },
      { id: 't2', kind: 'expense', date: '2026-12-11', accountId: 'bank', toAccountId: null, categoryId: 'food', amountCents: 99, description: '', tags: [], installment: null, recurrenceId: null, excludeFromReports: false, sourceUids: [] },
    ], T)
    await saveAssets(t, 'u1', [{ symbol: 'WEGE3', name: 'WEG', assetClass: 'br_stock', currency: 'BRL', objective: 'growth', exchange: 'b3' }], T)
    await saveTrades(t, 'u1', [{ id: 'x1', date: '2026-12-10', kind: 'buy', symbol: 'WEGE3', quantity: 10, unitPrice: 46, currency: 'BRL', fees: 0, fxRate: 1, note: '', accountId: null }], T)
    await saveTargets(t, 'u1', 'class', new Map([['br_stock', 0.3]]))
  })
  await deleteTransaction(conn.db, 'u1', 't2', T)
})
afterEach(() => conn.client.close())

describe('backup', () => {
  it('ida e volta compactada devolve exatamente os mesmos dados, inclusive excluídos e arquivados', async () => {
    const before = await readFinance(conn.db, 'u1')
    const doc = decodeBackup(encodeBackup(await buildBackup(conn.db, 'u1')))
    expect(summarize(doc)).toMatchObject({ accounts: 1, transactions: 1, trades: 1, firstDate: '2026-12-10', lastDate: '2026-12-11' })

    // Estraga os dados e restaura.
    await conn.client.execute("update transactions set amount_cents = 1 where user_id = 'u1'")
    await restoreBackup(conn.db, 'u1', doc)
    expect(await readFinance(conn.db, 'u1')).toEqual(before)
    const deleted = await conn.client.execute("select deleted_at from transactions where id = 't2'")
    expect(deleted.rows[0]!.deleted_at).toBe(T)
    expect((await readInvestments(conn.db, 'u1')).targets).toEqual(new Map([['br_stock', 0.3]]))
  })

  it('restaurar não mexe em outro usuário e pode trazer os dados para outra conta', async () => {
    const doc = await buildBackup(conn.db, 'u1')
    await restoreBackup(conn.db, 'u2', doc)
    expect((await readFinance(conn.db, 'u2')).transactions.map((t) => t.id)).toEqual(['t1'])
    expect((await readFinance(conn.db, 'u1')).transactions.map((t) => t.id)).toEqual(['t1'])
  })

  it('arquivo que não é backup é recusado com mensagem', () => {
    expect(() => decodeBackup(Buffer.from('{"format":"outra-coisa"}'))).toThrow('não é um backup do Octopus válido')
    expect(() => decodeBackup(Buffer.from('lixo'))).toThrow('JSON inválido')
  })
})

describe('retenção', () => {
  it('mantém 7 diários, 8 semanais e 12 mensais', () => {
    // Um backup por dia durante 2 anos.
    const files = Array.from({ length: 730 }, (_, i) => {
      const d = new Date(Date.UTC(2025, 0, 1) + i * 86_400_000).toISOString().slice(0, 10)
      return { id: d, date: d }
    })
    const gone = new Set(filesToDelete(files))
    const kept = files.filter((f) => !gone.has(f.id)).map((f) => f.date)
    expect(kept.length).toBeLessThanOrEqual(7 + 8 + 12)
    expect(kept).toContain('2026-12-31')
    expect(kept).toContain('2026-12-25')
    // O último de cada um dos 12 meses mais recentes.
    expect(kept).toContain('2026-01-31')
    expect(kept).not.toContain('2025-06-15')
  })

  it('poucos backups: nada é apagado', () => {
    expect(filesToDelete([{ id: 'a', date: '2026-12-01' }, { id: 'b', date: '2026-12-02' }])).toEqual([])
  })
})
