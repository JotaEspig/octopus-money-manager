import { accountBalances } from '@/domain/balances'
import { cardStatements, cardSummary, dueInfo } from '@/domain/card'
import { accountOverview, categoryBreakdown, monthOf, monthSummary, yearSummary } from '@/domain/reports'
import type { Account, Category, Recurrence, Transaction } from '@/domain/types'
import { addDays } from '@/lib/dates'
import type { AccountInput, CategoryInput, UpdateRecurrenceInput, UpdateTransactionInput } from '@/lib/schemas'
import type { FinanceData as SheetData } from '@/db/finance'
import { normalizeLabel } from '@/domain/labels'

/**
 * Consultas sobre as finanças, no formato que um AGENTE lê bem
 * (usadas pelo servidor MCP). Funções puras: recebem os dados e "hoje".
 *
 * Convenção: todo valor sai em REAIS (número com até 2 casas), porque é a
 * unidade que as ferramentas de escrita recebem (`amount`). O domínio continua
 * em centavos; a conversão acontece só aqui e em `plan.ts`.
 */

export const reais = (cents: number): number => Math.round(cents) / 100

// ---------------------------------------------------------------------------
// Nomes e visões de entidades
// ---------------------------------------------------------------------------

export function categoryPath(categories: readonly Category[], id: string | null): string | null {
  if (!id) return null
  const c = categories.find((x) => x.id === id)
  if (!c) return null
  const parent = c.parentId ? categories.find((x) => x.id === c.parentId) : undefined
  return parent ? `${parent.name} › ${c.name}` : c.name
}

const accountName = (accounts: readonly Account[], id: string | null) => (id ? (accounts.find((a) => a.id === id)?.name ?? null) : null)

export function transactionView(t: Transaction, data: SheetData) {
  return {
    id: t.id,
    date: t.date,
    kind: t.kind,
    accountId: t.accountId,
    account: accountName(data.accounts, t.accountId),
    toAccountId: t.toAccountId,
    toAccount: accountName(data.accounts, t.toAccountId),
    categoryId: t.categoryId,
    category: categoryPath(data.categories, t.categoryId),
    /** Na moeda da conta de origem. */
    amount: reais(t.amountCents),
    /** Só câmbio: quanto entrou no destino, na moeda dele. */
    toAmount: t.toAmountCents !== undefined ? reais(t.toAmountCents) : null,
    tags: t.tags,
    description: t.description,
    installment: t.installment,
    recurrenceId: t.recurrenceId,
    excludeFromReports: t.excludeFromReports,
    /** Calculado de uma operação do Investimentos (caixa da corretora): só leitura, muda-se a operação. */
    tradeId: t.tradeId ?? null,
    /** Carimbo para editar/excluir com proteção de conflito. Vazio em linha digitada à mão ainda sem carimbo. */
    updatedAt: data.stamps.get(t.id) ?? '',
  }
}

export function recurrenceView(r: Recurrence, data: SheetData) {
  return {
    id: r.id,
    kind: r.kind,
    frequency: r.frequency,
    accountId: r.accountId,
    account: accountName(data.accounts, r.accountId),
    toAccountId: r.toAccountId,
    categoryId: r.categoryId,
    category: categoryPath(data.categories, r.categoryId),
    amount: reais(r.amountCents),
    description: r.description,
    nextDate: r.nextDate,
    endDate: r.endDate,
    active: !data.inactiveRecurrenceIds.has(r.id),
    updatedAt: data.stamps.get(r.id) ?? '',
  }
}

// ---------------------------------------------------------------------------
// Visão geral e cadastro
// ---------------------------------------------------------------------------

function activeCards(data: SheetData): Account[] {
  const used = new Set(data.transactions.map((t) => t.accountId))
  return data.accounts.filter(
    (a) => a.kind === 'credit_card' && a.closingDay !== null && a.dueDay !== null && !data.archivedAccountIds.has(a.id) && used.has(a.id),
  )
}

function cardStatus(card: Account, data: SheetData, today: string) {
  const s = cardSummary(card, data.transactions, today)
  const due = dueInfo(s, today)
  return {
    cardId: card.id,
    card: card.name,
    closedOn: s.closedOn,
    dueOn: due.dueOn,
    closedUnpaid: reais(s.closedUnpaidCents),
    inProgress: reais(s.inProgressCents),
    dueState: due.state,
    daysToDue: due.days,
  }
}

export function overview(data: SheetData, today: string) {
  const o = accountOverview(data.accounts, data.archivedAccountIds, data.transactions, today, data.fx)
  const month = monthOf(today)
  const m = monthSummary(data.transactions, month)
  return {
    today,
    netWorth: reais(o.netWorthCents),
    assets: reais(o.assetsCents),
    debts: reais(o.debtsCents),
    accounts: o.rows.map((r) => ({
      id: r.account.id,
      name: r.account.name,
      kind: r.account.kind,
      group: r.account.groupName,
      currency: r.account.currency,
      /** Na moeda da conta. */
      balance: reais(r.balanceCents),
      /** Em reais, pela cotação de hoje (igual a `balance` em conta em reais). */
      balanceBRL: reais(r.balanceBrlCents),
    })),
    currentMonth: { month, income: reais(m.incomeCents), expense: reais(m.expenseCents), balance: reais(m.balanceCents) },
    cards: activeCards(data).map((c) => cardStatus(c, data, today)),
    futureTransactions: data.transactions.filter((t) => t.date > today).length,
    rowsWithProblems: data.issues.length,
  }
}

export function catalog(data: SheetData, today: string) {
  const balances = accountBalances(data.accounts, data.transactions, today)
  const tops = data.categories.filter((c) => c.parentId === null)
  const categoryNode = (c: Category) => ({ id: c.id, name: c.name, archived: data.archivedCategoryIds.has(c.id) })
  return {
    accounts: data.accounts.map((a) => ({
      id: a.id,
      name: a.name,
      kind: a.kind,
      group: a.groupName,
      closingDay: a.closingDay,
      dueDay: a.dueDay,
      linkedAccountId: a.linkedAccountId,
      archived: data.archivedAccountIds.has(a.id),
      currency: a.currency,
      /** Na moeda da conta. */
      balance: reais(balances.get(a.id) ?? 0),
    })),
    categories: (['expense', 'income'] as const).map((type) => ({
      type,
      items: tops
        .filter((c) => c.type === type)
        .map((c) => ({ ...categoryNode(c), children: data.categories.filter((s) => s.parentId === c.id).map(categoryNode) })),
    })),
    recurrences: data.recurrences.map((r) => recurrenceView(r, data)),
  }
}

// ---------------------------------------------------------------------------
// Busca de lançamentos
// ---------------------------------------------------------------------------

export interface TransactionFilter {
  from?: string | undefined
  to?: string | undefined
  accountId?: string | undefined
  categoryId?: string | undefined
  kind?: Transaction['kind'] | undefined
  text?: string | undefined
  minAmount?: number | undefined
  maxAmount?: number | undefined
  limit?: number | undefined
}

/** Sem período, busca o mês corrente. Ordem: mais recente primeiro. */
export function searchTransactions(data: SheetData, f: TransactionFilter, today: string) {
  const month = monthOf(today)
  const from = f.from ?? (f.to ? undefined : `${month}-01`)
  const to = f.to ?? (f.from ? undefined : addDays(`${monthOf(addDays(`${month}-28`, 7))}-01`, -1))
  const catIds = f.categoryId ? new Set([f.categoryId, ...data.categories.filter((c) => c.parentId === f.categoryId).map((c) => c.id)]) : null
  const needle = f.text ? normalizeLabel(f.text) : null
  const limit = Math.min(Math.max(f.limit ?? 100, 1), 500)

  const matches = data.transactions
    .filter((t) => {
      if (from && t.date < from) return false
      if (to && t.date > to) return false
      if (f.accountId && t.accountId !== f.accountId && t.toAccountId !== f.accountId) return false
      if (catIds && !(t.categoryId && catIds.has(t.categoryId))) return false
      if (f.kind && t.kind !== f.kind) return false
      const amount = Math.abs(t.amountCents) / 100
      if (f.minAmount !== undefined && amount < f.minAmount) return false
      if (f.maxAmount !== undefined && amount > f.maxAmount) return false
      if (needle) {
        const hay = normalizeLabel([t.description, ...t.tags, categoryPath(data.categories, t.categoryId) ?? ''].join(' '))
        if (!hay.includes(needle)) return false
      }
      return true
    })
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))

  return {
    period: { from: from ?? null, to: to ?? null },
    total: matches.length,
    shown: Math.min(matches.length, limit),
    transactions: matches.slice(0, limit).map((t) => transactionView(t, data)),
  }
}

// ---------------------------------------------------------------------------
// Relatórios
// ---------------------------------------------------------------------------

function breakdown(data: SheetData, month: string, kind: 'income' | 'expense') {
  const b = categoryBreakdown(data.transactions, data.categories, month, kind)
  return {
    total: reais(b.totalCents),
    categories: b.slices.map((s) => ({
      id: s.id,
      name: s.name,
      amount: reais(s.cents),
      share: Math.round(s.share * 1000) / 1000,
      children: s.children.map((c) => ({ id: c.id, name: c.name, amount: reais(c.cents) })),
    })),
  }
}

/** `AAAA-MM`: resumo e categorias do mês. `AAAA`: os 12 meses e o total do ano. */
export function periodReport(data: SheetData, period: string) {
  if (/^\d{4}-\d{2}$/.test(period)) {
    const m = monthSummary(data.transactions, period)
    return {
      month: period,
      income: reais(m.incomeCents),
      expense: reais(m.expenseCents),
      balance: reais(m.balanceCents),
      expenseByCategory: breakdown(data, period, 'expense'),
      incomeByCategory: breakdown(data, period, 'income'),
    }
  }
  if (/^\d{4}$/.test(period)) {
    const y = yearSummary(data.transactions, Number(period))
    return {
      year: y.year,
      income: reais(y.incomeCents),
      expense: reais(y.expenseCents),
      balance: reais(y.balanceCents),
      months: y.months.map((m) => ({
        month: m.month,
        income: reais(m.incomeCents),
        expense: reais(m.expenseCents),
        balance: reais(m.balanceCents),
        netWorthEndOfMonth: m.netWorthCents === null ? null : reais(m.netWorthCents),
        transactions: m.count,
      })),
    }
  }
  throw new Error('Período inválido: use AAAA-MM (mês) ou AAAA (ano).')
}

export function cardReport(data: SheetData, cardId: string, today: string, last = 6) {
  const card = data.accounts.find((a) => a.id === cardId)
  if (!card) throw new Error(`Conta ${cardId} não existe.`)
  if (card.kind !== 'credit_card' || card.closingDay === null || card.dueDay === null) throw new Error(`"${card.name}" não é cartão de crédito.`)
  const statements = cardStatements(card, data.transactions)
  return {
    ...cardStatus(card, data, today),
    closingDay: card.closingDay,
    dueDay: card.dueDay,
    statements: statements.slice(-last).map((s) => ({
      id: s.id,
      closesOn: s.closesOn,
      dueOn: s.dueOn,
      total: reais(s.totalCents),
      paid: reais(s.paidCents),
      status: s.status,
    })),
  }
}

// ---------------------------------------------------------------------------
// Verificação
// ---------------------------------------------------------------------------

/**
 * Sinais de que algo precisa de atenção. Nada aqui é erro do app: são
 * situações que a pessoa provavelmente quer revisar.
 */
export function checkData(data: SheetData, today: string, uncategorizedDays = 90) {
  const balances = accountBalances(data.accounts, data.transactions, today)
  const since = addDays(today, -uncategorizedDays)

  const uncategorized = data.transactions.filter(
    (t) => (t.kind === 'expense' || t.kind === 'income') && !t.categoryId && t.date >= since && t.date <= today,
  )

  const groups = new Map<string, Transaction[]>()
  for (const t of data.transactions) {
    const key = [t.date, t.kind, t.accountId, t.toAccountId ?? '', t.amountCents, normalizeLabel(t.description), t.installment?.groupId ?? ''].join('|')
    groups.set(key, [...(groups.get(key) ?? []), t])
  }
  const duplicates = [...groups.values()].filter((g) => g.length > 1)

  return {
    rowsWithProblems: data.issues.slice(0, 50),
    overdueRecurrences: data.recurrences
      .filter((r) => !data.inactiveRecurrenceIds.has(r.id) && r.frequency === 'monthly' && r.nextDate < today)
      .map((r) => recurrenceView(r, data)),
    cardsNeedingAttention: activeCards(data)
      .map((c) => cardStatus(c, data, today))
      .filter((c) => c.dueState === 'overdue' || c.dueState === 'today' || c.dueState === 'soon'),
    uncategorized: { since, count: uncategorized.length, sample: uncategorized.slice(0, 20).map((t) => transactionView(t, data)) },
    possibleDuplicates: duplicates.slice(0, 20).map((g) => g.map((t) => transactionView(t, data))),
    archivedAccountsWithBalance: data.accounts
      .filter((a) => data.archivedAccountIds.has(a.id) && (balances.get(a.id) ?? 0) !== 0)
      .map((a) => ({ id: a.id, name: a.name, balance: reais(balances.get(a.id) ?? 0) })),
  }
}

// ---------------------------------------------------------------------------
// Forma editável (para edições parciais: atual + mudanças → validação completa)
// ---------------------------------------------------------------------------

export function transactionInput(t: Transaction, updatedAt: string): UpdateTransactionInput {
  return {
    kind: t.kind,
    date: t.date,
    accountId: t.accountId,
    toAccountId: t.toAccountId,
    categoryId: t.categoryId,
    amount: reais(t.amountCents),
    toAmount: t.toAmountCents !== undefined ? reais(t.toAmountCents) : null,
    description: t.description,
    tags: t.tags,
    excludeFromReports: t.excludeFromReports,
    expectedUpdatedAt: updatedAt,
  }
}

export function accountInput(a: Account, archived: boolean): AccountInput {
  return { name: a.name, kind: a.kind, closingDay: a.closingDay, dueDay: a.dueDay, linkedAccountId: a.linkedAccountId, archived }
}

export function categoryInput(c: Category, archived: boolean): CategoryInput {
  return { name: c.name, type: c.type, parentId: c.parentId, archived }
}

export function recurrenceInput(r: Recurrence, active: boolean, updatedAt: string): UpdateRecurrenceInput {
  return { description: r.description, amount: reais(r.amountCents), nextDate: r.nextDate, endDate: r.endDate, active, expectedUpdatedAt: updatedAt }
}
