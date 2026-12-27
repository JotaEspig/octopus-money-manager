import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { BASE_CURRENCY, fxTableWithFallback, withBrlAmounts, type FxTable } from '@/domain/fx'
import { withTradeEntries, type TradeCashMove } from '@/domain/trade-entries'
import type { Account, Category, Recurrence, Transaction } from '@/domain/types'
import { tradeCashCents } from '@/investments/domain/cash'
import { TRADE_KIND_LABELS, type Trade } from '@/investments/domain/types'
import type { Db } from './client'
import { readFx } from './market'
import { accounts, categories, recurrences, trades, transactionSources, transactionTags, transactions, users } from './schema'

/**
 * Finanças no banco. Lê e grava nos MESMOS tipos do domínio que o app usa com
 * a planilha (`FinanceData` tem a forma de `SheetData`), para a troca de
 * origem não mexer em regra de escrita (`src/server/plan.ts`) nem em tela.
 */

export interface FinanceData {
  accounts: Account[]
  categories: Category[]
  transactions: Transaction[]
  recurrences: Recurrence[]
  archivedAccountIds: Set<string>
  archivedCategoryIds: Set<string>
  inactiveRecurrenceIds: Set<string>
  /** `updated_at` de cada lançamento e recorrência, por id — base do conflito otimista. */
  stamps: Map<string, string>
  /**
   * Cotações (PTAX, ou a taxa dos câmbios lançados) das moedas das contas, para
   * converter totais em reais (`src/domain/fx.ts`). Vazio sem `withTrades`.
   */
  fx: FxTable
  /** Linhas ilegíveis: sempre vazio no banco (os tipos garantem), mantido pela forma. */
  issues: { sheet: string; row: number; messages: string[] }[]
}

/** O que uma transação do Drizzle aceita (para compor gravações numa só). */
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type Conn = Db | Tx

export async function ensureUser(db: Db, user: { id: string; email: string }): Promise<void> {
  await db.insert(users).values(user).onConflictDoUpdate({ target: users.id, set: { email: user.email } })
}

/**
 * Roda gravações numa transação com a checagem de chave estrangeira adiada
 * para o commit: dá para gravar uma conta antes da conta a que ela se liga,
 * ou um lançamento antes da categoria nova, na mesma operação.
 */
export async function inTransaction<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.run(sql`PRAGMA defer_foreign_keys = ON`)
    return fn(tx)
  })
}

// ---------------------------------------------------------------------------
// Leitura

/**
 * O ledger de finanças. Com `withTrades`, é a VISÃO do app: junta as operações
 * do Investimentos como lançamentos calculados nas contas das corretoras
 * (`src/domain/trade-entries.ts`), carrega as cotações das moedas das contas e
 * converte para reais a receita/despesa em moeda estrangeira (`brlCents`) — é
 * assim que app, MCP e Visão geral leem.
 * Sem, é só o que está na tabela: quem GRAVA a partir do que leu (importação,
 * recuperação ao abrir) usa assim, para nunca persistir uma projeção.
 */
export async function readFinance(db: Db, userId: string, options: { withTrades?: boolean } = {}): Promise<FinanceData> {
  const [accountRows, categoryRows, recurrenceRows, transactionRows, tagRows, sourceRows, moves] = await Promise.all([
    db.select().from(accounts).where(eq(accounts.userId, userId)).orderBy(accounts.sortOrder, accounts.name),
    db.select().from(categories).where(eq(categories.userId, userId)).orderBy(categories.sortOrder, categories.name),
    db.select().from(recurrences).where(eq(recurrences.userId, userId)),
    db
      .select()
      .from(transactions)
      .where(and(eq(transactions.userId, userId), isNull(transactions.deletedAt)))
      .orderBy(transactions.date, transactions.createdAt),
    db.select().from(transactionTags).where(eq(transactionTags.userId, userId)),
    db.select().from(transactionSources).where(eq(transactionSources.userId, userId)),
    options.withTrades ? readTradeMoves(db, userId) : Promise.resolve([]),
  ])

  const currencyOf = new Map(accountRows.map((r) => [r.id, r.currency || BASE_CURRENCY]))
  const foreign = [...new Set(currencyOf.values())].filter((c) => c !== BASE_CURRENCY)
  const ptax: Record<string, { date: string; rate: number }[]> = {}
  if (options.withTrades) {
    for (const c of foreign) ptax[c] = (await readFx(db, c)).map((p) => ({ date: p.date, rate: p.value }))
  }

  const tagsOf = groupValues(tagRows.map((r) => [r.transactionId, r.tag]))
  const sourcesOf = groupValues(sourceRows.map((r) => [r.transactionId, r.sourceUid]))
  const stamps = new Map<string, string>()

  const txs: Transaction[] = transactionRows.map((r) => {
    stamps.set(r.id, r.updatedAt)
    return {
      id: r.id,
      kind: r.kind as Transaction['kind'],
      date: r.date,
      accountId: r.accountId,
      toAccountId: r.toAccountId,
      categoryId: r.categoryId,
      amountCents: r.amountCents,
      ...(r.toAmountCents !== null ? { toAmountCents: r.toAmountCents } : {}),
      description: r.description,
      tags: tagsOf.get(r.id) ?? [],
      installment:
        r.installmentGroupId && r.installmentNumber !== null && r.installmentTotal !== null
          ? { groupId: r.installmentGroupId, number: r.installmentNumber, total: r.installmentTotal }
          : null,
      recurrenceId: r.recurrenceId,
      excludeFromReports: r.excludedFromReports,
      sourceUids: sourcesOf.get(r.id) ?? [],
    }
  })

  const recs: Recurrence[] = recurrenceRows.map((r) => {
    stamps.set(r.id, r.updatedAt)
    return {
      id: r.id,
      kind: r.kind as Recurrence['kind'],
      frequency: r.frequency as Recurrence['frequency'],
      accountId: r.accountId,
      toAccountId: r.toAccountId,
      categoryId: r.categoryId,
      amountCents: r.amountCents,
      description: r.description,
      nextDate: r.nextDate,
      endDate: r.endDate,
    }
  })

  const accountList: Account[] = accountRows.map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind as Account['kind'],
      groupName: r.groupName,
      closingDay: r.closingDay,
      dueDay: r.dueDay,
      linkedAccountId: r.linkedAccountId,
      order: r.sortOrder,
      currency: r.currency,
    }))
  const ledger = withTradeEntries(txs, moves.map((m) => ({ ...m, cents: m.centsIn(currencyOf.get(m.accountId) ?? BASE_CURRENCY) })))
  const fx = options.withTrades ? fxTableWithFallback(ptax, ledger, accountList) : {}

  return {
    accounts: accountList,
    categories: categoryRows.map((r) => ({ id: r.id, name: r.name, type: r.type as Category['type'], parentId: r.parentId, order: r.sortOrder })),
    transactions: options.withTrades ? withBrlAmounts(ledger, accountList, fx) : ledger,
    recurrences: recs,
    archivedAccountIds: new Set(accountRows.filter((r) => r.archivedAt).map((r) => r.id)),
    archivedCategoryIds: new Set(categoryRows.filter((r) => r.archivedAt).map((r) => r.id)),
    inactiveRecurrenceIds: new Set(recurrenceRows.filter((r) => !r.active).map((r) => r.id)),
    stamps,
    fx,
    issues: [],
  }
}

/** Operações ligadas a uma conta; o efeito no caixa sai da carteira, na moeda da conta. */
async function readTradeMoves(db: Db, userId: string): Promise<(Omit<TradeCashMove, 'cents'> & { centsIn: (currency: string) => number })[]> {
  const rows = await db
    .select()
    .from(trades)
    .where(and(eq(trades.userId, userId), isNull(trades.deletedAt), sql`${trades.accountId} IS NOT NULL`))
    .orderBy(trades.date, trades.createdAt)
  return rows.map((r) => {
    const trade: Trade = {
      id: r.id,
      date: r.date,
      kind: r.kind as Trade['kind'],
      symbol: r.symbol,
      quantity: r.quantity,
      unitPrice: r.unitPrice,
      currency: r.currency as Trade['currency'],
      fees: r.fees,
      fxRate: r.fxRate,
      note: r.note,
      accountId: r.accountId,
    }
    return { tradeId: r.id, date: r.date, accountId: r.accountId!, centsIn: (currency: string) => tradeCashCents(trade, currency), description: `${TRADE_KIND_LABELS[trade.kind]} ${r.symbol}` }
  })
}

function groupValues(pairs: [string, string][]): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const [key, value] of pairs) out.set(key, [...(out.get(key) ?? []), value])
  return out
}

// ---------------------------------------------------------------------------
// Gravação (upsert por id; arquivar guarda a data da PRIMEIRA vez)

/** `archived_at` preserva a data original se já estava arquivado; desarquivar zera. */
const keepArchivedAt = (column: string) =>
  sql.raw(`CASE WHEN excluded.archived_at IS NULL THEN NULL ELSE COALESCE(${column}, excluded.archived_at) END`)

export async function saveAccounts(db: Conn, userId: string, list: readonly Account[], archivedIds: ReadonlySet<string>, at: string): Promise<void> {
  if (list.length === 0) return
  await db
    .insert(accounts)
    .values(
      list.map((a) => ({
        userId,
        id: a.id,
        name: a.name,
        kind: a.kind,
        groupName: a.groupName,
        closingDay: a.closingDay,
        dueDay: a.dueDay,
        linkedAccountId: a.linkedAccountId,
        currency: a.currency,
        sortOrder: a.order,
        archivedAt: archivedIds.has(a.id) ? at : null,
        updatedAt: at,
      })),
    )
    .onConflictDoUpdate({
      target: [accounts.userId, accounts.id],
      set: {
        name: sql`excluded.name`,
        kind: sql`excluded.kind`,
        groupName: sql`excluded.group_name`,
        closingDay: sql`excluded.closing_day`,
        dueDay: sql`excluded.due_day`,
        linkedAccountId: sql`excluded.linked_account_id`,
        currency: sql`excluded.currency`,
        sortOrder: sql`excluded.sort_order`,
        archivedAt: keepArchivedAt('accounts.archived_at'),
        updatedAt: sql`excluded.updated_at`,
      },
    })
}

export async function saveCategories(db: Conn, userId: string, list: readonly Category[], archivedIds: ReadonlySet<string>, at: string): Promise<void> {
  if (list.length === 0) return
  await db
    .insert(categories)
    .values(
      list.map((c) => ({
        userId,
        id: c.id,
        name: c.name,
        type: c.type,
        parentId: c.parentId,
        sortOrder: c.order,
        archivedAt: archivedIds.has(c.id) ? at : null,
        updatedAt: at,
      })),
    )
    .onConflictDoUpdate({
      target: [categories.userId, categories.id],
      set: {
        name: sql`excluded.name`,
        type: sql`excluded.type`,
        parentId: sql`excluded.parent_id`,
        sortOrder: sql`excluded.sort_order`,
        archivedAt: keepArchivedAt('categories.archived_at'),
        updatedAt: sql`excluded.updated_at`,
      },
    })
}

export async function saveRecurrences(db: Conn, userId: string, list: readonly Recurrence[], inactiveIds: ReadonlySet<string>, at: string): Promise<void> {
  if (list.length === 0) return
  await db
    .insert(recurrences)
    .values(
      list.map((r) => ({
        userId,
        id: r.id,
        kind: r.kind,
        frequency: r.frequency,
        accountId: r.accountId,
        toAccountId: r.toAccountId,
        categoryId: r.categoryId,
        amountCents: r.amountCents,
        description: r.description,
        nextDate: r.nextDate,
        endDate: r.endDate,
        active: !inactiveIds.has(r.id),
        updatedAt: at,
      })),
    )
    .onConflictDoUpdate({
      target: [recurrences.userId, recurrences.id],
      set: {
        kind: sql`excluded.kind`,
        frequency: sql`excluded.frequency`,
        accountId: sql`excluded.account_id`,
        toAccountId: sql`excluded.to_account_id`,
        categoryId: sql`excluded.category_id`,
        amountCents: sql`excluded.amount_cents`,
        description: sql`excluded.description`,
        nextDate: sql`excluded.next_date`,
        endDate: sql`excluded.end_date`,
        active: sql`excluded.active`,
        updatedAt: sql`excluded.updated_at`,
      },
    })
}

/** Upsert de lançamentos com tags e origens. Reativa um lançamento excluído se ele voltar. */
export async function saveTransactions(db: Conn, userId: string, list: readonly Transaction[], at: string): Promise<void> {
  if (list.length === 0) return
  const ids = list.map((t) => t.id)
  // Em lotes: o SQLite limita o número de parâmetros por comando.
  for (const chunk of chunks(list, 200)) {
    await db
      .insert(transactions)
      .values(
        chunk.map((t) => ({
          userId,
          id: t.id,
          kind: t.kind,
          date: t.date,
          accountId: t.accountId,
          toAccountId: t.toAccountId,
          categoryId: t.categoryId,
          amountCents: t.amountCents,
          toAmountCents: t.toAmountCents ?? null,
          description: t.description,
          excludedFromReports: t.excludeFromReports,
          installmentGroupId: t.installment?.groupId ?? null,
          installmentNumber: t.installment?.number ?? null,
          installmentTotal: t.installment?.total ?? null,
          recurrenceId: t.recurrenceId,
          updatedAt: at,
        })),
      )
      .onConflictDoUpdate({
        target: [transactions.userId, transactions.id],
        set: {
          kind: sql`excluded.kind`,
          date: sql`excluded.date`,
          accountId: sql`excluded.account_id`,
          toAccountId: sql`excluded.to_account_id`,
          categoryId: sql`excluded.category_id`,
          amountCents: sql`excluded.amount_cents`,
          toAmountCents: sql`excluded.to_amount_cents`,
          description: sql`excluded.description`,
          excludedFromReports: sql`excluded.excluded_from_reports`,
          installmentGroupId: sql`excluded.installment_group_id`,
          installmentNumber: sql`excluded.installment_number`,
          installmentTotal: sql`excluded.installment_total`,
          recurrenceId: sql`excluded.recurrence_id`,
          updatedAt: sql`excluded.updated_at`,
          deletedAt: sql`NULL`,
        },
      })
  }
  for (const chunk of chunks(ids, 400)) {
    await db.delete(transactionTags).where(and(eq(transactionTags.userId, userId), inArray(transactionTags.transactionId, chunk)))
  }
  const tagRows = list.flatMap((t) => [...new Set(t.tags)].map((tag) => ({ userId, transactionId: t.id, tag })))
  for (const chunk of chunks(tagRows, 300)) await db.insert(transactionTags).values(chunk)
  // Origens só se acumulam: um uid do .mmbak nunca deixa de ser daquele lançamento.
  const sourceRows = list.flatMap((t) => [...new Set(t.sourceUids)].map((sourceUid) => ({ userId, transactionId: t.id, sourceUid })))
  for (const chunk of chunks(sourceRows, 300)) await db.insert(transactionSources).values(chunk).onConflictDoNothing()
}

/** Exclusão lógica. `false` se o lançamento não existe (ou já estava excluído). */
export async function deleteTransaction(db: Conn, userId: string, id: string, at: string): Promise<boolean> {
  const res = await db
    .update(transactions)
    .set({ deletedAt: at, updatedAt: at })
    .where(and(eq(transactions.userId, userId), eq(transactions.id, id), isNull(transactions.deletedAt)))
    .returning({ id: transactions.id })
  return res.length > 0
}

function chunks<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}
