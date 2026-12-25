import { randomUUID } from 'node:crypto'
import { localDate } from '@/lib/dates'
import type { Recurrence, Transaction } from '@/domain/types'
import { NotFoundError } from '@/lib/errors'
import type { AccountInput, CategoryInput, CreateTransactionInput, PayCardInput, UpdateRecurrenceInput, UpdateTransactionInput } from '@/lib/schemas'
import { encodeAccount, encodeCategory, encodeRecurrence, encodeTransaction } from '@/sheets/codec'
import { patchRow, upsertRows, type SheetData } from '@/sheets/repositories'
import { ACCOUNTS_SHEET, CATEGORIES_SHEET, RECURRENCES_SHEET, TRANSACTIONS_SHEET } from '@/sheets/schema'
import { applyToCatalog, planAccount, planCategory, type CatalogChange, type CatalogState } from './catalog-plan'
import { assertUnchanged, planCreate, planPayCard, planUpdate, planUpdateRecurrence, type Catalog } from './plan'
import { getContext, getData, patchCache } from './store'

/**
 * Comandos de escrita: leem a planilha FRESCA, planejam (`plan.ts`, puro) e
 * gravam. Depois atualizam o cache com o que gravaram.
 */

const catalogOf = (d: SheetData): Catalog => ({ accounts: d.accounts, categories: d.categories, archivedAccountIds: d.archivedAccountIds })

export interface Saved {
  /** Os lançamentos gravados, já com o carimbo `Atualizado em`. */
  transactions: { transaction: Transaction; updatedAt: string }[]
  recurrence: Recurrence | null
  /** Carimbo da gravação — vale também para a recorrência (que precisa dele para edição com proteção de conflito). */
  updatedAt: string
}

export async function createTransactions(input: CreateTransactionInput, preloaded?: SheetData): Promise<Saved> {
  const ctx = getContext()
  const data = preloaded ?? (await getData({ fresh: true }))
  const plan = planCreate(input, catalogOf(data), { newId: randomUUID })
  const updatedAt = new Date().toISOString()
  const catalog = { accounts: data.accounts, categories: data.categories }

  await upsertRows(ctx, TRANSACTIONS_SHEET, plan.transactions.map((t) => ({ id: t.id, cells: encodeTransaction(t, catalog, { updatedAt }) })))
  if (plan.recurrence) {
    await upsertRows(ctx, RECURRENCES_SHEET, [{ id: plan.recurrence.id, cells: encodeRecurrence(plan.recurrence, catalog, { updatedAt }) }])
  }

  patchCache((d) => {
    const stamps = new Map(d.stamps)
    for (const t of plan.transactions) stamps.set(t.id, updatedAt)
    if (plan.recurrence) stamps.set(plan.recurrence.id, updatedAt)
    return {
      ...d,
      transactions: [...d.transactions, ...plan.transactions],
      recurrences: plan.recurrence ? [...d.recurrences, plan.recurrence] : d.recurrences,
      stamps,
    }
  })
  return { transactions: plan.transactions.map((transaction) => ({ transaction, updatedAt })), recurrence: plan.recurrence, updatedAt }
}

export async function updateTransaction(id: string, input: UpdateTransactionInput): Promise<{ transaction: Transaction; updatedAt: string }> {
  const ctx = getContext()
  const data = await getData({ fresh: true })
  const existing = data.transactions.find((t) => t.id === id)
  const updated = planUpdate(id, input, existing, data.stamps.get(id), catalogOf(data))
  const updatedAt = new Date().toISOString()

  await upsertRows(ctx, TRANSACTIONS_SHEET, [{ id, cells: encodeTransaction(updated, { accounts: data.accounts, categories: data.categories }, { updatedAt }) }])
  patchCache((d) => ({
    ...d,
    transactions: d.transactions.map((t) => (t.id === id ? updated : t)),
    stamps: new Map(d.stamps).set(id, updatedAt),
  }))
  return { transaction: updated, updatedAt }
}

/** Exclusão LÓGICA: marca `Excluído` e carimba. A linha continua na planilha. */
export async function deleteTransaction(id: string, expectedUpdatedAt = ''): Promise<void> {
  const ctx = getContext()
  const data = await getData({ fresh: true })
  const existing = data.transactions.find((t) => t.id === id)
  if (!existing) throw new NotFoundError('Este lançamento não existe mais. Recarregue o app.')
  // Mesma defesa da edição: não apaga uma linha que mudou por baixo.
  assertUnchanged(expectedUpdatedAt, data.stamps.get(id))

  const updatedAt = new Date().toISOString()
  const done = await patchRow(ctx, TRANSACTIONS_SHEET, id, { deleted: true, updatedAt })
  if (!done) throw new NotFoundError('Este lançamento não existe mais. Recarregue o app.')
  patchCache((d) => {
    const stamps = new Map(d.stamps)
    stamps.delete(id)
    return { ...d, transactions: d.transactions.filter((t) => t.id !== id), stamps }
  })
}

export async function payCard(input: PayCardInput): Promise<Saved> {
  const data = await getData({ fresh: true })
  return createTransactions(planPayCard(input, catalogOf(data)), data)
}

export async function updateRecurrence(id: string, input: UpdateRecurrenceInput): Promise<{ recurrence: Recurrence; inactive: boolean; updatedAt: string }> {
  const ctx = getContext()
  const data = await getData({ fresh: true })
  const { recurrence, inactive } = planUpdateRecurrence(input, data.recurrences.find((r) => r.id === id), data.stamps.get(id))
  const updatedAt = new Date().toISOString()

  await upsertRows(ctx, RECURRENCES_SHEET, [
    { id, cells: encodeRecurrence(recurrence, { accounts: data.accounts, categories: data.categories }, { updatedAt, inactive }) },
  ])
  patchCache((d) => {
    const inactiveIds = new Set(d.inactiveRecurrenceIds)
    if (inactive) inactiveIds.add(id)
    else inactiveIds.delete(id)
    return {
      ...d,
      recurrences: d.recurrences.map((r) => (r.id === id ? recurrence : r)),
      inactiveRecurrenceIds: inactiveIds,
      stamps: new Map(d.stamps).set(id, updatedAt),
    }
  })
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

/** Troca por id e acrescenta o novo, mantendo a ordem. */
function mergeById<T extends { id: string }>(list: readonly T[], changed: readonly T[]): T[] {
  return applyToCatalog(list, changed)
}

/**
 * Grava uma mudança de cadastro. ORDEM: lançamentos e recorrências (com os
 * nomes novos) ANTES das linhas de Contas/Categorias. Se algo falhar no meio,
 * repetir o mesmo pedido termina o serviço: as linhas já reescritas ficam
 * ilegíveis só até a conta/categoria ser gravada, e as que faltam ainda casam
 * com o nome antigo e entram na cascata de novo.
 */
async function writeCatalogChange(data: SheetData, change: CatalogChange): Promise<void> {
  const ctx = getContext()
  const updatedAt = new Date().toISOString()
  const accounts = mergeById(data.accounts, change.accounts)
  const categories = mergeById(data.categories, change.categories)
  const catalog = { accounts, categories }

  const txs = [...change.transactions, ...change.newTransactions]
  await upsertRows(ctx, TRANSACTIONS_SHEET, txs.map((t) => ({ id: t.id, cells: encodeTransaction(t, catalog, { updatedAt }) })))
  await upsertRows(
    ctx,
    RECURRENCES_SHEET,
    change.recurrences.map((r) => ({ id: r.id, cells: encodeRecurrence(r, catalog, { updatedAt, inactive: data.inactiveRecurrenceIds.has(r.id) }) })),
  )
  await upsertRows(ctx, CATEGORIES_SHEET, change.categories.map((c) => ({ id: c.id, cells: encodeCategory(c, categories, change.archivedCategoryIds.has(c.id)) })))
  await upsertRows(ctx, ACCOUNTS_SHEET, change.accounts.map((a) => ({ id: a.id, cells: encodeAccount(a, accounts, change.archivedAccountIds.has(a.id)) })))

  patchCache((d) => {
    const stamps = new Map(d.stamps)
    for (const t of txs) stamps.set(t.id, updatedAt)
    for (const r of change.recurrences) stamps.set(r.id, updatedAt)
    return {
      ...d,
      accounts,
      categories,
      transactions: mergeById(d.transactions, txs),
      recurrences: mergeById(d.recurrences, change.recurrences),
      archivedAccountIds: change.archivedAccountIds,
      archivedCategoryIds: change.archivedCategoryIds,
      stamps,
    }
  })
}

export async function saveAccount(input: AccountInput, id: string | null): Promise<{ id: string }> {
  const data = await getData({ fresh: true })
  const change = planAccount(input, id, stateOf(data), { newId: randomUUID, today: localDate(Date.now()) })
  await writeCatalogChange(data, change)
  return { id: change.accounts[0]!.id }
}

export async function saveCategory(input: CategoryInput, id: string | null): Promise<{ id: string }> {
  const data = await getData({ fresh: true })
  const change = planCategory(input, id, stateOf(data), { newId: randomUUID })
  await writeCatalogChange(data, change)
  return { id: change.categories[0]!.id }
}
