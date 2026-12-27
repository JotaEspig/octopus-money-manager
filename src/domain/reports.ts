import { addDays, addMonths, daysInMonth, weekdayOf } from '@/lib/dates'
import { accountBalances, creditedCents, effectOn } from './balances'
import { BASE_CURRENCY, reportCents, toBrlCents, type FxTable } from './fx'
import type { Account, Category, Transaction } from './types'

/**
 * Consultas de relatório — o que as telas mostram. Puras e sem I/O: o app as
 * roda no navegador sobre o snapshot, e os mesmos números alimentam o servidor.
 *
 * Regras:
 * - receita/despesa de relatório ignora `excludeFromReports`;
 * - transferência e ajuste nunca são receita nem despesa;
 * - saldo ignora `excludeFromReports` (aquilo não altera saldo);
 * - receita/despesa somam em REAIS (`reportCents`); saldo de conta é na moeda
 *   dela, e o que soma contas converte pela cotação da data (`fx.ts`).
 */

export const monthOf = (date: string) => date.slice(0, 7)

export interface MonthSummary {
  incomeCents: number
  expenseCents: number
  /** Receitas − despesas. */
  balanceCents: number
}

export function monthSummary(txs: readonly Transaction[], month: string): MonthSummary {
  let incomeCents = 0
  let expenseCents = 0
  for (const t of txs) {
    if (t.excludeFromReports || monthOf(t.date) !== month) continue
    if (t.kind === 'income') incomeCents += reportCents(t)
    else if (t.kind === 'expense') expenseCents += reportCents(t)
  }
  return { incomeCents, expenseCents, balanceCents: incomeCents - expenseCents }
}

export interface DayGroup {
  date: string
  incomeCents: number
  expenseCents: number
  /** Todos os tipos (transferência aparece na lista, como no app do celular). */
  items: Transaction[]
}

/** Dias com movimento, do mais recente para o mais antigo. Sem `month`, agrupa tudo (busca). */
export function groupByDay(txs: readonly Transaction[], month?: string): DayGroup[] {
  const days = new Map<string, DayGroup>()
  for (const t of txs) {
    if (month !== undefined && monthOf(t.date) !== month) continue
    const day = days.get(t.date) ?? { date: t.date, incomeCents: 0, expenseCents: 0, items: [] }
    day.items.push(t)
    if (!t.excludeFromReports) {
      if (t.kind === 'income') day.incomeCents += reportCents(t)
      else if (t.kind === 'expense') day.expenseCents += reportCents(t)
    }
    days.set(t.date, day)
  }
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date))
}

export interface CategorySlice {
  /** Id da categoria de topo; `null` = sem categoria. */
  id: string | null
  name: string
  cents: number
  /** Fração do total (0..1). */
  share: number
  children: { id: string; name: string; cents: number }[]
}

export interface CategoryBreakdown {
  totalCents: number
  slices: CategorySlice[]
}

/** Total por categoria de topo (subcategorias somam no pai), da maior para a menor. */
export function categoryBreakdown(
  txs: readonly Transaction[],
  categories: readonly Category[],
  month: string,
  kind: 'income' | 'expense',
): CategoryBreakdown {
  const byId = new Map(categories.map((c) => [c.id, c]))
  const tops = new Map<string | null, { cents: number; children: Map<string, number> }>()
  let totalCents = 0

  for (const t of txs) {
    if (t.kind !== kind || t.excludeFromReports || monthOf(t.date) !== month) continue
    const own = t.categoryId ? byId.get(t.categoryId) : undefined
    const top = own?.parentId ? byId.get(own.parentId) : own
    const topId = top?.id ?? null
    const slice = tops.get(topId) ?? { cents: 0, children: new Map<string, number>() }
    slice.cents += reportCents(t)
    if (own?.parentId) slice.children.set(own.id, (slice.children.get(own.id) ?? 0) + reportCents(t))
    tops.set(topId, slice)
    totalCents += reportCents(t)
  }

  const slices = [...tops.entries()]
    .map(([id, s]) => ({
      id,
      name: id ? (byId.get(id)?.name ?? 'Categoria removida') : 'Sem categoria',
      cents: s.cents,
      share: totalCents === 0 ? 0 : s.cents / totalCents,
      children: [...s.children.entries()]
        .map(([cid, cents]) => ({ id: cid, name: byId.get(cid)?.name ?? '?', cents }))
        .sort((a, b) => b.cents - a.cents),
    }))
    .sort((a, b) => b.cents - a.cents)
  return { totalCents, slices }
}

export interface MonthPoint {
  month: string
  incomeCents: number
  expenseCents: number
}

/** Os `count` meses que terminam em `endMonth` (inclusive), do mais antigo ao mais novo. */
export function monthlySeries(txs: readonly Transaction[], endMonth: string, count: number): MonthPoint[] {
  return Array.from({ length: count }, (_, i) => {
    const month = monthOf(addMonths(`${endMonth}-01`, i - (count - 1)))
    const s = monthSummary(txs, month)
    return { month, incomeCents: s.incomeCents, expenseCents: s.expenseCents }
  })
}

/**
 * Patrimônio líquido no fim de cada mês, em reais; `null` antes do primeiro
 * lançamento. Conta em moeda estrangeira vale o saldo dela pela cotação do
 * fim do mês (`money`); sem `money`, tudo é tratado como real.
 */
export function netWorthSeries(
  txs: readonly Transaction[],
  endMonth: string,
  count: number,
  money?: { accounts: readonly Account[]; fx: FxTable },
): { month: string; cents: number | null }[] {
  const sorted = [...txs].sort((a, b) => a.date.localeCompare(b.date))
  const currencyOf = new Map(money?.accounts.map((a) => [a.id, a.currency || BASE_CURRENCY]) ?? [])
  const balances = new Map<string, number>()
  const add = (id: string, cents: number) => balances.set(id, (balances.get(id) ?? 0) + cents)
  let next = 0
  let any = false
  return Array.from({ length: count }, (_, i) => {
    const month = monthOf(addMonths(`${endMonth}-01`, i - (count - 1)))
    for (; next < sorted.length && monthOf(sorted[next]!.date) <= month; next++) {
      const t = sorted[next]!
      any = true
      if (t.kind === 'income' || t.kind === 'adjustment') add(t.accountId, t.amountCents)
      else {
        add(t.accountId, -t.amountCents)
        if (t.kind === 'transfer' && t.toAccountId) add(t.toAccountId, creditedCents(t))
      }
    }
    if (!any) return { month, cents: null }
    const monthEnd = `${month}-31`
    let cents = 0
    for (const [id, balance] of balances) {
      const currency = currencyOf.get(id) ?? BASE_CURRENCY
      cents += money ? toBrlCents(money.fx, currency, balance, monthEnd) : balance
    }
    return { month, cents }
  })
}

export interface AccountRow {
  account: Account
  /** Na moeda da conta. */
  balanceCents: number
  /** Em reais, pela cotação de `asOf` (igual a `balanceCents` em conta em reais). */
  balanceBrlCents: number
}

export interface AccountOverview {
  rows: AccountRow[]
  /** Soma dos saldos positivos, em reais. */
  assetsCents: number
  /** Soma dos saldos negativos (valor ≤ 0). */
  debtsCents: number
  netWorthCents: number
}

/**
 * Contas ativas com saldo na data; contas arquivadas sem saldo ficam de fora.
 * Totais em reais: conta em moeda estrangeira converte pela cotação de `asOf`.
 */
export function accountOverview(
  accounts: readonly Account[],
  archivedIds: ReadonlySet<string>,
  txs: readonly Transaction[],
  asOf: string,
  fx: FxTable = {},
): AccountOverview {
  const balances = accountBalances(accounts, txs, asOf)
  const rows = accounts
    .filter((a) => !archivedIds.has(a.id))
    .map((account) => {
      const balanceCents = balances.get(account.id) ?? 0
      return { account, balanceCents, balanceBrlCents: toBrlCents(fx, account.currency || BASE_CURRENCY, balanceCents, asOf) }
    })
  let assetsCents = 0
  let debtsCents = 0
  for (const r of rows) {
    if (r.balanceBrlCents > 0) assetsCents += r.balanceBrlCents
    else debtsCents += r.balanceBrlCents
  }
  return { rows, assetsCents, debtsCents, netWorthCents: assetsCents + debtsCents }
}

export interface CalendarDay {
  date: string
  /** `false` nos dias de preenchimento dos meses vizinhos (completam as semanas). */
  inMonth: boolean
  incomeCents: number
  expenseCents: number
  count: number
}

/**
 * Grade do mês em semanas completas (7 dias), para a visão de calendário. Os
 * totais do dia seguem a regra dos relatórios (ignoram "fora dos relatórios",
 * transferência e ajuste); `count` conta todos os lançamentos do dia.
 * `weekStart`: 0 = domingo (padrão do app do celular), 1 = segunda.
 */
export function calendarMonth(txs: readonly Transaction[], month: string, weekStart: 0 | 1 = 0): CalendarDay[][] {
  const byDate = new Map(groupByDay(txs, month).map((d) => [d.date, d]))
  const first = `${month}-01`
  const lead = (weekdayOf(first) - weekStart + 7) % 7
  const length = daysInMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7)))
  const total = Math.ceil((lead + length) / 7) * 7

  const days: CalendarDay[] = Array.from({ length: total }, (_, i) => {
    const date = addDays(first, i - lead)
    const inMonth = monthOf(date) === month
    const g = inMonth ? byDate.get(date) : undefined
    return { date, inMonth, incomeCents: g?.incomeCents ?? 0, expenseCents: g?.expenseCents ?? 0, count: g?.items.length ?? 0 }
  })
  return Array.from({ length: total / 7 }, (_, w) => days.slice(w * 7, w * 7 + 7))
}

export interface WeekSummary {
  /** Primeiro e último dia DO MÊS dentro da semana (a semana é cortada nas bordas do mês). */
  start: string
  end: string
  incomeCents: number
  expenseCents: number
  /** Receitas − despesas. */
  balanceCents: number
  count: number
}

/**
 * Semanas do mês, como no app do celular: a primeira e a última são cortadas nas
 * bordas, para que as semanas SOMEM exatamente o total do mês.
 */
export function weeklySummary(txs: readonly Transaction[], month: string, weekStart: 0 | 1 = 0): WeekSummary[] {
  return calendarMonth(txs, month, weekStart).map((week) => {
    const inMonth = week.filter((d) => d.inMonth)
    const incomeCents = inMonth.reduce((s, d) => s + d.incomeCents, 0)
    const expenseCents = inMonth.reduce((s, d) => s + d.expenseCents, 0)
    return {
      start: inMonth[0]!.date,
      end: inMonth[inMonth.length - 1]!.date,
      incomeCents,
      expenseCents,
      balanceCents: incomeCents - expenseCents,
      count: inMonth.reduce((s, d) => s + d.count, 0),
    }
  })
}

export interface YearMonth {
  month: string
  incomeCents: number
  expenseCents: number
  balanceCents: number
  /** Patrimônio líquido no fim do mês; `null` antes do primeiro lançamento. */
  netWorthCents: number | null
  count: number
}

export interface YearSummary {
  year: number
  months: YearMonth[]
  incomeCents: number
  expenseCents: number
  balanceCents: number
}

/** Os 12 meses de um ano, com totais. */
export function yearSummary(txs: readonly Transaction[], year: number): YearSummary {
  const december = `${year}-12`
  const flow = monthlySeries(txs, december, 12)
  const worth = netWorthSeries(txs, december, 12)
  const counts = new Map<string, number>()
  for (const t of txs) if (t.date.startsWith(`${year}-`)) counts.set(monthOf(t.date), (counts.get(monthOf(t.date)) ?? 0) + 1)

  const months = flow.map((p, i) => ({
    month: p.month,
    incomeCents: p.incomeCents,
    expenseCents: p.expenseCents,
    balanceCents: p.incomeCents - p.expenseCents,
    netWorthCents: worth[i]?.cents ?? null,
    count: counts.get(p.month) ?? 0,
  }))
  const incomeCents = months.reduce((s, m) => s + m.incomeCents, 0)
  const expenseCents = months.reduce((s, m) => s + m.expenseCents, 0)
  return { year, months, incomeCents, expenseCents, balanceCents: incomeCents - expenseCents }
}

export interface StatementItem {
  transaction: Transaction
  /** Efeito na conta: positivo entra, negativo sai. */
  deltaCents: number
}

export interface StatementDay {
  date: string
  items: StatementItem[]
  /** Saldo da conta no FIM do dia — o número que o extrato do banco mostra. */
  closingCents: number
}

export interface AccountStatement {
  accountId: string
  month: string
  /** Saldo no fim do mês anterior. */
  openingCents: number
  inCents: number
  /** Saídas, como valor positivo. */
  outCents: number
  closingCents: number
  /** Dias com movimento, do mais recente para o mais antigo (como a lista). */
  days: StatementDay[]
}

/**
 * Extrato de UMA conta no mês: saldo inicial, entradas, saídas e o saldo no fim
 * de cada dia, para conferir lado a lado com o extrato do banco. Conta tudo que
 * mexe no saldo (inclusive o que está fora dos relatórios e o que tem data
 * futura dentro do mês).
 */
export function accountStatement(accountId: string, txs: readonly Transaction[], month: string): AccountStatement {
  const start = `${month}-01`
  let openingCents = 0
  const byDay = new Map<string, StatementItem[]>()
  for (const t of txs) {
    const deltaCents = effectOn(t, accountId)
    if (deltaCents === 0 && t.accountId !== accountId && t.toAccountId !== accountId) continue
    if (t.date < start) openingCents += deltaCents
    else if (monthOf(t.date) === month) byDay.set(t.date, [...(byDay.get(t.date) ?? []), { transaction: t, deltaCents }])
  }

  let running = openingCents
  let inCents = 0
  let outCents = 0
  const ascending = [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b))
  const days: StatementDay[] = ascending.map(([date, items]) => {
    for (const { deltaCents } of items) {
      running += deltaCents
      if (deltaCents > 0) inCents += deltaCents
      else outCents -= deltaCents
    }
    return { date, items, closingCents: running }
  })
  return { accountId, month, openingCents, inCents, outCents, closingCents: running, days: days.reverse() }
}
