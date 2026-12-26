import { eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { inTransaction, readFinance, saveAccounts, saveCategories, saveRecurrences, saveTransactions } from '@/db/finance'
import { accounts, categories, recurrences, transactions } from '@/db/schema'
import type { Account, Category, Recurrence, Transaction } from '@/domain/types'
import { normalizeLabel } from '@/domain/labels'

/**
 * Importa um backup `.mmbak` ou um JSON do formato de troca (já convertidos
 * para o domínio) para o banco.
 *
 * Só ACRESCENTA: o que já existe (mesmo ID, inclusive excluído) fica como está
 * — reimportar não desfaz edição nem ressuscita o que foi apagado. Rodar duas
 * vezes não duplica nada.
 */

export interface ImportCounts {
  added: number
  alreadyThere: number
}

export interface ImportReport {
  accounts: ImportCounts
  categories: ImportCounts
  transactions: ImportCounts
  recurrences: ImportCounts
  /** Do tempo da planilha (linhas ilegíveis); no banco, sempre vazio. */
  existingIssues: { sheet: string; row: number; messages: string[] }[]
}

/** O que o importador grava: o domínio mais os estados de arquivamento (o `.mmbak` não tem). */
export interface ImportSource {
  accounts: Account[]
  categories: Category[]
  transactions: Transaction[]
  recurrences: Recurrence[]
  archivedAccountIds?: ReadonlySet<string>
  archivedCategoryIds?: ReadonlySet<string>
  inactiveRecurrenceIds?: ReadonlySet<string>
}

export class ImportConflictError extends Error {
  override name = 'ImportConflictError'
}

async function idsOf(db: Db, userId: string) {
  const [a, c, t, r] = await Promise.all([
    db.select({ id: accounts.id }).from(accounts).where(eq(accounts.userId, userId)),
    db.select({ id: categories.id }).from(categories).where(eq(categories.userId, userId)),
    db.select({ id: transactions.id }).from(transactions).where(eq(transactions.userId, userId)),
    db.select({ id: recurrences.id }).from(recurrences).where(eq(recurrences.userId, userId)),
  ])
  const set = (rows: { id: string }[]) => new Set(rows.map((x) => x.id))
  return { accounts: set(a), categories: set(c), transactions: set(t), recurrences: set(r) }
}

export async function importIntoDb(db: Db, userId: string, source: ImportSource, options: { dryRun?: boolean } = {}): Promise<ImportReport> {
  const current = await readFinance(db, userId)
  const have = await idsOf(db, userId)

  const newAccounts = source.accounts.filter((a) => !have.accounts.has(a.id))
  const newCategories = source.categories.filter((c) => !have.categories.has(c.id))
  const newTransactions = source.transactions.filter((t) => !have.transactions.has(t.id))
  const newRecurrences = source.recurrences.filter((r) => !have.recurrences.has(r.id))

  // Nome igual com ID diferente viraria duas contas que a pessoa não distingue.
  for (const a of newAccounts) {
    const clash = current.accounts.find((x) => normalizeLabel(x.name) === normalizeLabel(a.name))
    if (clash) throw new ImportConflictError(`Já existe uma conta "${clash.name}" com outro ID. Renomeie uma delas antes de importar.`)
  }
  for (const c of newCategories) {
    const clash = current.categories.find((x) => x.type === c.type && x.parentId === c.parentId && normalizeLabel(x.name) === normalizeLabel(c.name))
    if (clash) throw new ImportConflictError(`Já existe a categoria "${clash.name}" com outro ID. Renomeie uma delas antes de importar.`)
  }

  const counts = (added: number, total: number): ImportCounts => ({ added, alreadyThere: total - added })
  const report: ImportReport = {
    accounts: counts(newAccounts.length, source.accounts.length),
    categories: counts(newCategories.length, source.categories.length),
    transactions: counts(newTransactions.length, source.transactions.length),
    recurrences: counts(newRecurrences.length, source.recurrences.length),
    existingIssues: [],
  }
  if (options.dryRun) return report

  const at = new Date().toISOString()
  const pick = (ids: ReadonlySet<string> | undefined, list: { id: string }[]) => new Set(list.filter((x) => ids?.has(x.id)).map((x) => x.id))
  await inTransaction(db, async (tx) => {
    await saveAccounts(tx, userId, newAccounts, pick(source.archivedAccountIds, newAccounts), at)
    await saveCategories(tx, userId, newCategories, pick(source.archivedCategoryIds, newCategories), at)
    await saveRecurrences(tx, userId, newRecurrences, pick(source.inactiveRecurrenceIds, newRecurrences), at)
    await saveTransactions(tx, userId, newTransactions, at)
  })
  return report
}
