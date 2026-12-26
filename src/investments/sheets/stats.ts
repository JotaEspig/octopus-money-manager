import { currencyExposure, incomeBetween, monthlyFlows, topConcentration, type CurrencyExposure, type MonthlyFlow } from '@/investments/domain/insights'
import {
  categoryReturns,
  cdiBenchmarkSeries,
  contributionsBetween,
  cumulativeReturnSeries,
  performanceOverview,
  performanceWindow,
  subtractMonths,
  tradesByCategory,
  type CategoryReturns,
  type CumulativeReturnPoint,
  type HistoryPoint,
  type PerformanceOverview,
} from '@/investments/domain/performance'
import { summarizePerformance, type PerformanceSummary } from '@/investments/domain/returns'
import { ASSET_CLASSES, OBJECTIVE_LABELS, OBJECTIVES, type AssetClass, type Objective, type PortfolioSummary, type Position } from '@/investments/domain/types'
import { today } from '@/investments/lib/dates'
import type { SheetsContext } from './client'
import { loadPortfolio } from './portfolio'
import { readPerformanceSeries } from './repositories'

/**
 * Tudo que a tela Estatísticas dos investimentos mostra, numa leitura só.
 *
 * Não há cálculo aqui: cada número vem de `src/investments/domain/` — os
 * MESMOS que o MCP devolve e que `inv:verify` compara com o Painel. Esta função
 * só junta as peças.
 */

type ClassRow = PortfolioSummary['byClass'][number]
type ObjectiveRow = PortfolioSummary['byObjective'][number]

export interface InvestmentStats {
  asOf: string
  totalBRL: number
  /** Câmbio USD→BRL usado no valor de mercado. */
  fxRate: number
  performance: PerformanceSummary
  /** Proventos recebidos: desde sempre e nos últimos 12 meses. */
  income: { totalBRL: number; last12MonthsBRL: number }
  overview: PerformanceOverview | null
  /** Rentabilidade acumulada × CDI (12 meses), em fração. */
  cumulative: CumulativeReturnPoint[]
  /** Patrimônio × o mesmo dinheiro no CDI (12 meses), em reais. */
  benchmark: { date: string; portfolioBRL: number; cdiBRL: number }[]
  /** Histórico inteiro do patrimônio (aba Histórico). */
  history: HistoryPoint[]
  /** Patrimônio e aporte líquido acumulado em cada snapshot: a distância é o resultado. */
  evolution: { date: string; valueBRL: number; investedBRL: number }[]
  byClass: (ClassRow & { returns: CategoryReturns })[]
  byObjective: (ObjectiveRow & { returns: CategoryReturns })[]
  /** Objetivos sem meta e sem valor ficam de fora; posições sem objetivo, somadas aqui. */
  unclassifiedBRL: number
  positions: Position[]
  currencies: CurrencyExposure[]
  top5Share: number
  flows: MonthlyFlow[]
}

export async function loadInvestmentStats(context: SheetsContext): Promise<InvestmentStats> {
  const [{ positions, summary, data }, { history, categories, cdi }] = await Promise.all([loadPortfolio(context), readPerformanceSeries(context)])
  const asOf = today()
  const categoryTrades = tradesByCategory(data.assets, data.contracts, data.trades)

  const window = performanceWindow(history)
  const benchmark = cdiBenchmarkSeries(window, data.trades, cdi)

  const classOrder = new Map<AssetClass, number>(ASSET_CLASSES.map((c, i) => [c, i]))
  const objectiveOrder = new Map<Objective, number>(OBJECTIVES.map((o, i) => [o, i]))

  const byObjective = summary.byObjective
    .filter((row) => row.valueBRL > 0 || (row.target ?? 0) > 0)
    .map((row) => ({
      ...row,
      label: row.label || OBJECTIVE_LABELS[row.objective],
      returns: categoryReturns(categories[`goal_${row.objective}`] ?? [], categoryTrades.byObjective.get(row.objective) ?? []),
    }))
    .sort((a, b) => (objectiveOrder.get(a.objective) ?? 0) - (objectiveOrder.get(b.objective) ?? 0))

  return {
    asOf,
    totalBRL: summary.totalBRL,
    fxRate: data.fxRate,
    performance: summarizePerformance(data.trades, summary.totalBRL, asOf),
    income: { totalBRL: incomeBetween(data.trades, null, asOf), last12MonthsBRL: incomeBetween(data.trades, subtractMonths(asOf, 12), asOf) },
    overview: performanceOverview(history, data.trades, cdi),
    cumulative: cumulativeReturnSeries(history, data.trades, cdi),
    benchmark: window.map((point, i) => ({ date: point.date, portfolioBRL: point.totalBRL, cdiBRL: Math.round((benchmark[i] ?? 0) * 100) / 100 })),
    history,
    evolution: history.map((point) => ({ date: point.date, valueBRL: point.totalBRL, investedBRL: Math.round(contributionsBetween(data.trades, null, point.date) * 100) / 100 })),
    byClass: summary.byClass
      .map((row) => ({ ...row, returns: categoryReturns(categories[row.assetClass] ?? [], categoryTrades.byClass.get(row.assetClass) ?? []) }))
      .sort((a, b) => (classOrder.get(a.assetClass) ?? 0) - (classOrder.get(b.assetClass) ?? 0)),
    byObjective,
    unclassifiedBRL: Math.max(0, positions.filter((p) => !p.objective).reduce((s, p) => s + p.marketValueBRL, 0)),
    positions: [...positions].filter((p) => p.quantity > 0 || p.marketValueBRL > 0).sort((a, b) => b.marketValueBRL - a.marketValueBRL),
    currencies: currencyExposure(positions),
    top5Share: topConcentration(positions, 5),
    flows: monthlyFlows(data.trades, asOf.slice(0, 7), 24),
  }
}
