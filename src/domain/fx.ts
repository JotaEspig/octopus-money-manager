import type { Account, Transaction } from './types'

/**
 * Moeda no Finanças: cada conta guarda saldo na SUA moeda; o que soma contas
 * (patrimônio, relatórios) converte para reais aqui.
 *
 * - Cotação: PTAX de venda (a mesma da carteira), a do dia ou a última antes
 *   dele. Sem nenhuma PTAX da moeda, vale a taxa implícita dos câmbios
 *   lançados (R$ que saiu ÷ moeda que entrou) — `fxTableWithFallback`.
 * - Saldo em moeda estrangeira vale pela cotação da data em que se olha
 *   (marcação a mercado): o patrimônio de um mês usa a cotação do fim do mês.
 * - Receita/despesa em moeda estrangeira entra nos relatórios pela cotação do
 *   DIA do lançamento (`brlCents`), que não muda depois.
 */

/** Por moeda, pontos `{ date, rate }` em ordem de data. Rate = reais por 1 unidade. */
export type FxTable = Readonly<Record<string, readonly { date: string; rate: number }[]>>

export const BASE_CURRENCY = 'BRL'

/** Reais por unidade da moeda na data. `null` se não há cotação nenhuma. */
export function fxRate(fx: FxTable, currency: string, date: string): number | null {
  if (currency === BASE_CURRENCY) return 1
  const points = fx[currency]
  if (!points || points.length === 0) return null
  let found: number | null = null
  for (const p of points) {
    if (p.date > date) break
    found = p.rate
  }
  // Antes da primeira cotação conhecida: a primeira é o melhor palpite.
  return found ?? points[0]!.rate
}

/** Centavos da moeda → centavos de real. Sem cotação, 0 (e quem mostra avisa). */
export function toBrlCents(fx: FxTable, currency: string, cents: number, date: string): number {
  if (currency === BASE_CURRENCY) return cents
  const rate = fxRate(fx, currency, date)
  return rate === null ? 0 : Math.round(cents * rate)
}

/** Moeda de cada conta (padrão BRL). */
export function currencyByAccount(accounts: readonly Account[]): Map<string, string> {
  return new Map(accounts.map((a) => [a.id, a.currency || BASE_CURRENCY]))
}

/** Câmbio = transferência entre contas de moedas diferentes. */
export function isExchange(t: Transaction, currencyOf: ReadonlyMap<string, string>): boolean {
  if (t.kind !== 'transfer' || !t.toAccountId) return false
  return (currencyOf.get(t.accountId) ?? BASE_CURRENCY) !== (currencyOf.get(t.toAccountId) ?? BASE_CURRENCY)
}

/**
 * Taxas implícitas dos câmbios REAL → moeda lançados, por moeda: a cotação de
 * quem não tem PTAX (ou antes de ela ser buscada).
 */
export function impliedRates(txs: readonly Transaction[], accounts: readonly Account[]): FxTable {
  const currencyOf = currencyByAccount(accounts)
  const out: Record<string, { date: string; rate: number }[]> = {}
  for (const t of txs) {
    if (!isExchange(t, currencyOf) || !t.toAmountCents) continue
    const from = currencyOf.get(t.accountId)!
    const to = currencyOf.get(t.toAccountId!)!
    if (from === BASE_CURRENCY) (out[to] ??= []).push({ date: t.date, rate: t.amountCents / t.toAmountCents })
    else if (to === BASE_CURRENCY) (out[from] ??= []).push({ date: t.date, rate: t.toAmountCents / t.amountCents })
  }
  for (const list of Object.values(out)) list.sort((a, b) => a.date.localeCompare(b.date))
  return out
}

/** A PTAX quando há; senão, as taxas dos câmbios lançados. */
export function fxTableWithFallback(ptax: FxTable, txs: readonly Transaction[], accounts: readonly Account[]): FxTable {
  const implied = impliedRates(txs, accounts)
  const out: Record<string, readonly { date: string; rate: number }[]> = { ...implied }
  for (const [currency, points] of Object.entries(ptax)) if (points.length > 0) out[currency] = points
  return out
}

/** Preenche `brlCents` nas receitas e despesas de contas em moeda estrangeira. */
export function withBrlAmounts(txs: readonly Transaction[], accounts: readonly Account[], fx: FxTable): Transaction[] {
  const currencyOf = currencyByAccount(accounts)
  return txs.map((t) => {
    const currency = currencyOf.get(t.accountId) ?? BASE_CURRENCY
    if (currency === BASE_CURRENCY || (t.kind !== 'income' && t.kind !== 'expense')) return t
    return { ...t, brlCents: toBrlCents(fx, currency, t.amountCents, t.date) }
  })
}

/** O valor que receita/despesa soma nos relatórios: em reais. */
export function reportCents(t: Transaction): number {
  return t.brlCents ?? t.amountCents
}
