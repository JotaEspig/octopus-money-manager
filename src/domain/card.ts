import { addMonths, daysBetween, daysInMonth, formatDate, parseDate } from '@/lib/dates'
import type { Account, Transaction } from './types'

/**
 * FATURA DO CARTÃO — regra validada contra os pagamentos reais do backup.
 *
 * Uma compra feita NO dia do fechamento já entra na PRÓXIMA fatura (a fatura
 * fecha ao início desse dia). Com `closingDay = 9`, compra de 8/mar fica na
 * fatura de março; compra de 9/mar vai para abril. Testado contra 28 pagamentos
 * de 3 cartões: a convenção "inclusiva" errava dois meses, esta acerta todos.
 *
 * A fatura é despesas MENOS receitas na conta do cartão (estorno lançado como
 * receita reduz a fatura — foi o que explicou a única divergência do backup).
 */

export interface StatementPeriod {
  /** Mês do fechamento, `YYYY-MM`. Identifica a fatura. */
  id: string
  /** Primeiro dia que ainda NÃO entra (o dia do fechamento), `YYYY-MM-DD`. */
  closesOn: string
  dueOn: string
}

/** Dia efetivo de fechamento no mês (31 em fevereiro vira 28/29). */
function effectiveDay(day: number, year: number, month: number): number {
  return Math.min(day, daysInMonth(year, month))
}

/** Em qual fatura (mês de fechamento) cai uma compra feita em `date`. */
export function statementFor(date: string, closingDay: number, dueDay: number): StatementPeriod {
  const { year, month, day } = parseDate(date)
  const closesThisMonth = day < effectiveDay(closingDay, year, month)

  const first = formatDate(year, month, 1)
  const closing = closesThisMonth ? first : addMonths(first, 1)
  const { year: cy, month: cm } = parseDate(closing)

  // Vence no mesmo mês se o vencimento vem depois do fechamento; senão, no seguinte.
  const dueBase = dueDay > closingDay ? closing : addMonths(closing, 1)
  const { year: dy, month: dm } = parseDate(dueBase)

  return {
    id: `${cy}-${cm.toString().padStart(2, '0')}`,
    closesOn: formatDate(cy, cm, effectiveDay(closingDay, cy, cm)),
    dueOn: formatDate(dy, dm, effectiveDay(dueDay, dy, dm)),
  }
}

const dayBefore = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)

/** Fechamento mais recente que já passou (no dia do fechamento a fatura já fechou). */
export function lastClosing(today: string, closingDay: number): string {
  const { year, month, day } = parseDate(today)
  const effective = effectiveDay(closingDay, year, month)
  if (day >= effective) return formatDate(year, month, effective)
  const prev = parseDate(addMonths(formatDate(year, month, 1), -1))
  return formatDate(prev.year, prev.month, effectiveDay(closingDay, prev.year, prev.month))
}

export interface CardSummary {
  /** Fechamento mais recente que já passou. */
  closedOn: string
  /** Vencimento da fatura que fechou em `closedOn`. */
  dueOn: string
  /** Fatura(s) fechada(s) ainda não paga(s): despesas − estornos até o fechamento − pagamentos, nunca negativo. */
  closedUnpaidCents: number
  /** Despesas − estornos do último fechamento até hoje. */
  inProgressCents: number
  /**
   * Vencimento da fatura FECHADA MAIS ANTIGA ainda não paga (pelo abatimento FIFO).
   * Difere de `dueOn` quando há mais de uma fatura em aberto: a mais velha vence antes.
   */
  oldestUnpaidDueOn: string | null
}

/**
 * Resumo de um cartão para a tela de contas e o painel. Equivale ao FIFO de
 * `cardStatements`, exceto quando existe fatura inteira só de estorno (total
 * negativo): aqui ela abate das demais; lá vale zero. Conferido por
 * `verify:sheet` contra a planilha.
 */
export function cardSummary(card: Account, transactions: readonly Transaction[], today: string): CardSummary {
  if (card.kind !== 'credit_card' || card.closingDay === null || card.dueDay === null) {
    throw new Error(`"${card.name}" não é um cartão de crédito com fechamento e vencimento`)
  }
  const closedOn = lastClosing(today, card.closingDay)
  // A fatura que fechou em `closedOn` é a de uma compra feita na véspera.
  const dueOn = statementFor(dayBefore(closedOn), card.closingDay, card.dueDay).dueOn

  let closedTotal = 0
  let payments = 0
  let inProgressCents = 0
  for (const t of transactions) {
    if (t.accountId === card.id && (t.kind === 'expense' || t.kind === 'income')) {
      const signed = t.kind === 'expense' ? t.amountCents : -t.amountCents
      if (t.date < closedOn) closedTotal += signed
      else if (t.date <= today) inProgressCents += signed
    } else if (t.kind === 'transfer' && t.toAccountId === card.id) {
      payments += t.amountCents
    }
  }
  const oldestUnpaid = cardStatements(card, transactions).find((st) => st.closesOn <= today && st.paidCents < st.totalCents)
  return { closedOn, dueOn, closedUnpaidCents: Math.max(0, closedTotal - payments), inProgressCents, oldestUnpaidDueOn: oldestUnpaid?.dueOn ?? null }
}

/**
 * Situação do vencimento, para DESTACAR no app (a planilha não destaca).
 * - `overdue`: venceu e ainda há fatura fechada em aberto;
 * - `today`: vence hoje;
 * - `soon`: vence nos próximos `soonDays` dias;
 * - `upcoming`: há fatura em aberto, mas o vencimento está longe;
 * - `none`: nada a pagar.
 */
export type DueState = 'none' | 'upcoming' | 'soon' | 'today' | 'overdue'

export interface DueInfo {
  state: DueState
  /** Dias até o vencimento; negativo = vencida há N dias. */
  days: number
  dueOn: string
}

export function dueInfo(summary: CardSummary, today: string, soonDays = 3): DueInfo {
  // A fatura MAIS ANTIGA em aberto é a que está mais atrasada.
  const dueOn = summary.oldestUnpaidDueOn ?? summary.dueOn
  if (summary.closedUnpaidCents <= 0) return { state: 'none', days: 0, dueOn }
  const days = daysBetween(today, dueOn)
  const state: DueState = days < 0 ? 'overdue' : days === 0 ? 'today' : days <= soonDays ? 'soon' : 'upcoming'
  return { state, days, dueOn }
}

export interface Statement extends StatementPeriod {
  /** Despesas − estornos. Pode ser negativo se só houver estorno. */
  totalCents: number
  /** Quanto dos pagamentos já cobriu esta fatura (mais antigas primeiro). */
  paidCents: number
  status: 'open' | 'partial' | 'paid'
}

/**
 * Faturas de um cartão. Pagamentos são transferências PARA a conta do cartão e
 * abatem as faturas da mais antiga para a mais nova — não importa em que mês o
 * usuário pagou. Pagamento a mais fica de crédito na última fatura.
 */
export function cardStatements(card: Account, transactions: readonly Transaction[]): Statement[] {
  if (card.kind !== 'credit_card' || card.closingDay === null || card.dueDay === null) {
    throw new Error(`"${card.name}" não é um cartão de crédito com fechamento e vencimento`)
  }

  const totals = new Map<string, Statement>()
  let paymentsCents = 0

  for (const t of transactions) {
    if (t.accountId === card.id && (t.kind === 'expense' || t.kind === 'income')) {
      const period = statementFor(t.date, card.closingDay, card.dueDay)
      const s = totals.get(period.id) ?? { ...period, totalCents: 0, paidCents: 0, status: 'open' as const }
      s.totalCents += t.kind === 'expense' ? t.amountCents : -t.amountCents
      totals.set(period.id, s)
    } else if (t.kind === 'transfer' && t.toAccountId === card.id) {
      paymentsCents += t.amountCents
    }
  }

  const list = [...totals.values()].sort((a, b) => a.id.localeCompare(b.id))
  let remaining = paymentsCents
  for (const [i, s] of list.entries()) {
    const isLast = i === list.length - 1
    const cover = isLast ? remaining : Math.min(Math.max(s.totalCents, 0), remaining)
    s.paidCents = cover
    remaining -= cover
    s.status = s.paidCents >= s.totalCents ? 'paid' : s.paidCents > 0 ? 'partial' : 'open'
  }
  return list
}
