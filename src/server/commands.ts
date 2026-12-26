import { randomUUID } from 'node:crypto'
import { localDate } from '@/lib/dates'
import type { Recurrence, Transaction } from '@/domain/types'
import { NotFoundError } from '@/lib/errors'
import type { AccountInput, CategoryInput, CreateTransactionInput, PayCardInput, UpdateRecurrenceInput, UpdateTransactionInput } from '@/lib/schemas'
import {
  deleteTransaction as deleteTransactionRow,
  inTransaction,
  saveAccounts,
  saveCategories,
  saveRecurrences,
  saveTransactions,
  type FinanceData,
} from '@/db/finance'
import { planAccount, planCategory, type CatalogChange, type CatalogState } from './catalog-plan'
import { assertUnchanged, planCreate, planPayCard, planUpdate, planUpdateRecurrence, type Catalog } from './plan'
import { getData, getScope } from './store'

/**
 * Comandos de escrita: leem o estado atual, planejam (`plan.ts`, puro) e
 * gravam no banco numa transação.
 */

type SheetData = FinanceData

const catalogOf = (d: SheetData): Catalog => ({ accounts: d.accounts, categories: d.categories, archivedAccountIds: d.archivedAccountIds })

export interface Saved {
  /** Os lançamentos gravados, já com o carimbo `Atualizado em`. */
  transactions: { transaction: Transaction; updatedAt: string }[]
  recurrence: Recurrence | null
  /** Carimbo da gravação — vale também para a recorrência (que precisa dele para edição com proteção de conflito). */
  updatedAt: string
}

export async function createTransactions(input: CreateTransactionInput, preloaded?: SheetData): Promise<Saved> {
  const { db, userId } = getScope()
  const data = preloaded ?? (await getData())
  const plan = planCreate(input, catalogOf(data), { newId: randomUUID })
  const updatedAt = new Date().toISOString()

  await inTransaction(db, async (tx) => {
    // A regra antes: a 1ª ocorrência aponta para ela.
    if (plan.recurrence) await saveRecurrences(tx, userId, [plan.recurrence], new Set(), updatedAt)
    await saveTransactions(tx, userId, plan.transactions, updatedAt)
  })
  return { transactions: plan.transactions.map((transaction) => ({ transaction, updatedAt })), recurrence: plan.recurrence, updatedAt }
}

export async function updateTransaction(id: string, input: UpdateTransactionInput): Promise<{ transaction: Transaction; updatedAt: string }> {
  const { db, userId } = getScope()
  const data = await getData()
  const existing = data.transactions.find((t) => t.id === id)
  const updated = planUpdate(id, input, existing, data.stamps.get(id), catalogOf(data))
  const updatedAt = new Date().toISOString()

  await saveTransactions(db, userId, [updated], updatedAt)
  return { transaction: updated, updatedAt }
}

/** Exclusão LÓGICA: marca `deleted_at` e carimba. O registro continua no banco. */
export async function deleteTransaction(id: string, expectedUpdatedAt = ''): Promise<void> {
  const { db, userId } = getScope()
  const data = await getData()
  const existing = data.transactions.find((t) => t.id === id)
  if (!existing) throw new NotFoundError('Este lançamento não existe mais. Recarregue o app.')
  // Mesma defesa da edição: não apaga uma linha que mudou por baixo.
  assertUnchanged(expectedUpdatedAt, data.stamps.get(id))

  const done = await deleteTransactionRow(db, userId, id, new Date().toISOString())
  if (!done) throw new NotFoundError('Este lançamento não existe mais. Recarregue o app.')
}

export async function payCard(input: PayCardInput): Promise<Saved> {
  const data = await getData()
  return createTransactions(planPayCard(input, catalogOf(data)), data)
}

export async function updateRecurrence(id: string, input: UpdateRecurrenceInput): Promise<{ recurrence: Recurrence; inactive: boolean; updatedAt: string }> {
  const { db, userId } = getScope()
  const data = await getData()
  const { recurrence, inactive } = planUpdateRecurrence(input, data.recurrences.find((r) => r.id === id), data.stamps.get(id))
  const updatedAt = new Date().toISOString()

  await saveRecurrences(db, userId, [recurrence], inactive ? new Set([id]) : new Set(), updatedAt)
  return { recurrence, inactive, updatedAt }
}

// ---------------------------------------------------------------------------
// Contas e categorias
// ---------------------------------------------------------------------------

const stateOf = (d: SheetData): CatalogState => ({
  accounts: d.accounts,
  categories: d.categories,
  transactions: d.transactions,
  recurrences: d.recurrences,
  archivedAccountIds: d.archivedAccountIds,
  archivedCategoryIds: d.archivedCategoryIds,
})

/**
 * Grava uma mudança de cadastro numa transação: contas e categorias, mais os
 * lançamentos e recorrências que a mudança tocou (o plano ainda os devolve da
 * época em que a planilha referenciava por NOME; no banco é por id e regravar
 * é inofensivo).
 */
async function writeCatalogChange(data: SheetData, change: CatalogChange): Promise<void> {
  const { db, userId } = getScope()
  const updatedAt = new Date().toISOString()
  const txs = [...change.transactions, ...change.newTransactions]
  await inTransaction(db, async (tx) => {
    await saveAccounts(tx, userId, change.accounts, change.archivedAccountIds, updatedAt)
    await saveCategories(tx, userId, change.categories, change.archivedCategoryIds, updatedAt)
    await saveRecurrences(tx, userId, change.recurrences, data.inactiveRecurrenceIds, updatedAt)
    await saveTransactions(tx, userId, txs, updatedAt)
  })
}

export async function saveAccount(input: AccountInput, id: string | null): Promise<{ id: string }> {
  const data = await getData()
  const change = planAccount(input, id, stateOf(data), { newId: randomUUID, today: localDate(Date.now()) })
  await writeCatalogChange(data, change)
  return { id: change.accounts[0]!.id }
}

export async function saveCategory(input: CategoryInput, id: string | null): Promise<{ id: string }> {
  const data = await getData()
  const change = planCategory(input, id, stateOf(data), { newId: randomUUID })
  await writeCatalogChange(data, change)
  return { id: change.categories[0]!.id }
}
