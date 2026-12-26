import { netValue } from './average-cost'
import type { Currency, Position, Trade } from './types'

/**
 * Leituras da carteira que a planilha não mostra, usadas pela tela de
 * Estatísticas. Puras e em REAIS (ao câmbio de cada operação, como
 * `netContributionBRL`), para somar com o resto do domínio.
 */

export interface MonthlyFlow {
  /** `AAAA-MM`. */
  month: string
  /** Compras, com taxas. */
  boughtBRL: number
  /** Vendas, líquidas de taxas. */
  soldBRL: number
  /** Dividendos e juros recebidos. */
  incomeBRL: number
}

/** `AAAA-MM` de `count` meses terminando em `endMonth` (inclusive), do mais antigo ao mais novo. */
export function monthRange(endMonth: string, count: number): string[] {
  const year = Number(endMonth.slice(0, 4))
  const month = Number(endMonth.slice(5, 7))
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(year, month - 1 - (count - 1 - i), 1))
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
  })
}

/** Compras, vendas e proventos por mês. Mês sem operação aparece zerado. */
export function monthlyFlows(trades: readonly Trade[], endMonth: string, count: number): MonthlyFlow[] {
  const flows = new Map(monthRange(endMonth, count).map((month) => [month, { month, boughtBRL: 0, soldBRL: 0, incomeBRL: 0 }]))
  for (const trade of trades) {
    const flow = flows.get(trade.date.slice(0, 7))
    if (!flow) continue
    const amountBRL = netValue(trade) * (trade.fxRate || 1)
    if (trade.kind === 'buy') flow.boughtBRL += amountBRL
    else if (trade.kind === 'sell') flow.soldBRL += amountBRL
    else flow.incomeBRL += amountBRL
  }
  return [...flows.values()].map((f) => ({ ...f, boughtBRL: round(f.boughtBRL), soldBRL: round(f.soldBRL), incomeBRL: round(f.incomeBRL) }))
}

/** Proventos (dividendos e juros) no intervalo `(from, to]`, em reais. `from` nulo = desde sempre. */
export function incomeBetween(trades: readonly Trade[], from: string | null, to: string): number {
  return round(
    trades
      .filter((t) => (t.kind === 'dividend' || t.kind === 'interest') && (from === null || t.date > from) && t.date <= to)
      .reduce((sum, t) => sum + netValue(t) * (t.fxRate || 1), 0),
  )
}

export interface CurrencyExposure {
  currency: Currency
  valueBRL: number
  share: number
}

/** Quanto do patrimônio está em cada moeda (valor de mercado de hoje, em reais). */
export function currencyExposure(positions: readonly Position[]): CurrencyExposure[] {
  const byCurrency = new Map<Currency, number>()
  for (const p of positions) byCurrency.set(p.currency, (byCurrency.get(p.currency) ?? 0) + p.marketValueBRL)
  const total = [...byCurrency.values()].reduce((s, v) => s + v, 0)
  return [...byCurrency.entries()]
    .map(([currency, valueBRL]) => ({ currency, valueBRL: round(valueBRL), share: total > 0 ? valueBRL / total : 0 }))
    .sort((a, b) => b.valueBRL - a.valueBRL)
}

/** Fração do patrimônio nas `n` maiores posições. */
export function topConcentration(positions: readonly Position[], n = 5): number {
  const values = positions.map((p) => p.marketValueBRL).filter((v) => v > 0).sort((a, b) => b - a)
  const total = values.reduce((s, v) => s + v, 0)
  return total > 0 ? values.slice(0, n).reduce((s, v) => s + v, 0) / total : 0
}

function round(value: number): number {
  return Math.round(value * 100) / 100
}
