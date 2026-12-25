import type { Account, Category, Recurrence, Transaction } from '@/domain/types'
import type { SheetsContext } from './client'
import {
  encodeAccount,
  encodeCategory,
  encodeRecurrence,
  encodeTransaction,
} from './codec'
import { readAll, upsertRows, type RowIssue } from './repositories'
import {
  ACCOUNTS_SHEET,
  CATEGORIES_SHEET,
  RECURRENCES_SHEET,
  TRANSACTIONS_SHEET,
  normalizeLabel,
} from './schema'

export interface ImportCounts {
  added: number
  alreadyThere: number
}

export interface ImportReport {
  accounts: ImportCounts
  categories: ImportCounts
  transactions: ImportCounts
  recurrences: ImportCounts
  /** Problemas que JÁ existiam na planilha antes de importar. */
  existingIssues: RowIssue[]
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

/**
 * Importa para a planilha um backup `.mmbak` ou um JSON do formato de troca
 * (`src/exchange/`), já convertidos para o domínio.
 *
 * Só ACRESCENTA: o que já existe (mesmo ID) é deixado como está, porque a
 * pessoa pode ter editado a linha à mão e reimportar não pode desfazer isso.
 * Por isso rodar duas vezes não duplica nem sobrescreve nada.
 */
export async function importBackup(
  ctx: SheetsContext,
  backup: ImportSource,
  options: { dryRun?: boolean } = {},
): Promise<ImportReport> {
  const current = await readAll(ctx)

  const have = {
    accounts: new Set(current.accounts.map((a) => a.id)),
    categories: new Set(current.categories.map((c) => c.id)),
    transactions: new Set(current.transactions.map((t) => t.id)),
    recurrences: new Set(current.recurrences.map((r) => r.id)),
  }
  const newAccounts = backup.accounts.filter((a) => !have.accounts.has(a.id))
  const newCategories = backup.categories.filter((c) => !have.categories.has(c.id))
  const newTransactions = backup.transactions.filter((t) => !have.transactions.has(t.id))
  const newRecurrences = backup.recurrences.filter((r) => !have.recurrences.has(r.id))

  // Nome é a chave de quem edita à mão: nome igual com ID diferente viraria ambiguidade.
  for (const a of newAccounts) {
    const clash = current.accounts.find((x) => normalizeLabel(x.name) === normalizeLabel(a.name))
    if (clash) throw new ImportConflictError(`Já existe na planilha uma conta "${clash.name}" com outro ID. Renomeie uma delas antes de importar.`)
  }
  for (const c of newCategories) {
    const clash = current.categories.find((x) => x.type === c.type && x.parentId === c.parentId && normalizeLabel(x.name) === normalizeLabel(c.name))
    if (clash) throw new ImportConflictError(`Já existe na planilha a categoria "${clash.name}" com outro ID. Renomeie uma delas antes de importar.`)
  }

  const counts = (added: number, total: number): ImportCounts => ({ added, alreadyThere: total - added })
  const report: ImportReport = {
    accounts: counts(newAccounts.length, backup.accounts.length),
    categories: counts(newCategories.length, backup.categories.length),
    transactions: counts(newTransactions.length, backup.transactions.length),
    recurrences: counts(newRecurrences.length, backup.recurrences.length),
    existingIssues: current.issues,
  }
  if (options.dryRun) return report

  const catalog = {
    accounts: [...current.accounts, ...newAccounts],
    categories: [...current.categories, ...newCategories],
  }
  const updatedAt = new Date().toISOString()

  // Contas e categorias primeiro: lançamentos as referenciam por nome.
  const archivedAccount = (id: string) => backup.archivedAccountIds?.has(id) ?? false
  const archivedCategory = (id: string) => backup.archivedCategoryIds?.has(id) ?? false
  const inactive = (id: string) => backup.inactiveRecurrenceIds?.has(id) ?? false
  await upsertRows(ctx, ACCOUNTS_SHEET, newAccounts.map((a) => ({ id: a.id, cells: encodeAccount(a, catalog.accounts, archivedAccount(a.id)) })))
  await upsertRows(ctx, CATEGORIES_SHEET, newCategories.map((c) => ({ id: c.id, cells: encodeCategory(c, catalog.categories, archivedCategory(c.id)) })))
  await upsertRows(ctx, TRANSACTIONS_SHEET, newTransactions.map((t) => ({ id: t.id, cells: encodeTransaction(t, catalog, { updatedAt }) })))
  await upsertRows(ctx, RECURRENCES_SHEET, newRecurrences.map((r) => ({ id: r.id, cells: encodeRecurrence(r, catalog, { updatedAt, inactive: inactive(r.id) }) })))
  return report
}
