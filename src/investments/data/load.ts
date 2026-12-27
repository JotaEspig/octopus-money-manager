import { eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { readHistory } from '@/db/history'
import { readInvestments } from '@/db/investments'
import { readCdi, readFx, readIpca, readPrices, readSplits } from '@/db/market'
import { instruments, marketSeries } from '@/db/schema'
import type { CdiEntry } from '@/investments/domain/fixed-income'
import type { IpcaEntry } from '@/investments/domain/inflation'
import type { HistoryPoint } from '@/investments/domain/performance'
import { buildPositions, buildSummary } from '@/investments/domain/positions'
import type { PortfolioSummary, Position } from '@/investments/domain/types'
import { adjustTradesForSplits, fixedIncomeMarketValues, lastOnOrBefore, type Split, type ValuationInput } from '@/investments/domain/valuation'
import type { Asset, AssetClass, FixedIncomeContract, Objective, Trade } from '@/investments/domain/types'

/**
 * A carteira a partir do BANCO, nos mesmos formatos que a planilha entregava
 * (`PortfolioData`, `Portfolio`, a série de desempenho) — para telas, MCP e
 * Estatísticas não perceberem a troca de origem.
 */

/** Tudo que `buildPositions` precisa (era o que a leitura da planilha entregava). */
export interface PortfolioData {
  trades: Trade[]
  assets: Asset[]
  contracts: FixedIncomeContract[]
  quotes: Map<string, number>
  fxRate: number
  targets: Map<AssetClass, number>
  objectiveTargets: Map<Objective, number>
}

export interface Portfolio {
  positions: Position[]
  summary: PortfolioSummary
  data: PortfolioData
}

/** Tudo que o cálculo diário precisa (`dailyValues`). */
export async function loadValuationInput(db: Db, userId: string): Promise<ValuationInput> {
  const [data, instrumentRows, seriesRows, cdiRows, ipcaRows] = await Promise.all([
    readInvestments(db, userId),
    db.select({ symbol: instruments.symbol, seriesKey: instruments.seriesKey }).from(instruments).where(eq(instruments.userId, userId)),
    db.select().from(marketSeries),
    readCdi(db),
    readIpca(db),
  ])
  const seriesOf = new Map(instrumentRows.map((r) => [r.symbol, r.seriesKey]))
  const currencyOf = new Map(seriesRows.map((s) => [s.key, s.currency]))
  const keys = [...new Set(instrumentRows.map((r) => r.seriesKey).filter((k): k is string => Boolean(k)))]
  const [prices, splits] = await Promise.all([readPrices(db, keys), readSplits(db, keys)])
  const currencies = [...new Set(data.assets.map((a) => currencyOf.get(seriesOf.get(a.symbol) ?? '') ?? a.currency).filter((c) => c !== 'BRL'))]
  const fx = new Map(await Promise.all(currencies.map(async (c) => [c, (await readFx(db, c)).map((p) => ({ date: p.date, close: p.value }))] as const)))

  return {
    trades: data.trades,
    assets: data.assets.map((a) => {
      const key = seriesOf.get(a.symbol) ?? null
      const seriesCurrency = key ? currencyOf.get(key) : undefined
      return { ...a, seriesKey: key, ...(seriesCurrency ? { seriesCurrency } : {}) }
    }),
    contracts: data.contracts,
    prices,
    splits,
    fx,
    cdi: cdiRows.map((r) => ({ date: r.date, rateDaily: r.rateDaily })) satisfies CdiEntry[],
    ipca: ipcaRows.map((r) => ({ month: r.month, rateMonthly: r.rateMonthly })) satisfies IpcaEntry[],
  }
}

/** A carteira de hoje: cotação = último fechamento, câmbio = última PTAX, renda fixa marcada na curva hoje. */
export async function loadPortfolio(db: Db, userId: string, today: string): Promise<Portfolio> {
  const [input, raw] = await Promise.all([loadValuationInput(db, userId), readInvestments(db, userId)])

  const splitsBySymbol = new Map<string, readonly Split[]>()
  const quotes = new Map<string, number>()
  for (const a of input.assets) {
    if (!a.seriesKey) continue
    const s = input.splits?.get(a.seriesKey)
    if (s?.length) splitsBySymbol.set(a.symbol, s)
    const last = lastOnOrBefore(input.prices.get(a.seriesKey) ?? [], today)
    if (last) quotes.set(a.symbol, last.close)
  }
  const usd = lastOnOrBefore(input.fx.get('USD') ?? [], today)
  const marketValues = fixedIncomeMarketValues(raw.trades, raw.contracts, input.cdi, input.ipca, today)

  const data: PortfolioData = {
    trades: adjustTradesForSplits(raw.trades, splitsBySymbol, today),
    assets: raw.assets,
    contracts: raw.contracts.map((c) => ({ ...c, marketValue: marketValues.get(c.symbol) ?? 0 })),
    quotes,
    fxRate: usd?.close ?? 1,
    targets: raw.targets,
    objectiveTargets: raw.objectiveTargets,
  }

  const positions = buildPositions({
    assets: data.assets,
    trades: data.trades,
    quotes: data.quotes,
    fxRate: data.fxRate,
    contracts: data.contracts,
    targets: data.targets,
    objectiveTargets: data.objectiveTargets,
  })
  return { positions, summary: buildSummary(positions, data.targets, new Date().toISOString(), data.objectiveTargets), data }
}

/** Segunda-feira da semana de `iso`. */
function weekKey(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  const back = (d.getUTCDay() + 6) % 7
  return new Date(d.getTime() - back * 86_400_000).toISOString().slice(0, 10)
}

/**
 * Um ponto por semana (o último dia dela), como a aba Histórico: as contas de
 * rentabilidade e os gráficos foram calibrados assim. O diário fica no banco.
 */
export function weekly(points: readonly HistoryPoint[]): HistoryPoint[] {
  const byWeek = new Map<string, HistoryPoint>()
  for (const p of points) byWeek.set(weekKey(p.date), p)
  return [...byWeek.values()].sort((a, b) => a.date.localeCompare(b.date))
}

/** O mesmo que `readPerformanceSeries` lia da planilha: histórico, categorias e CDI. */
export async function readPerformanceSeries(db: Db, userId: string): Promise<{ history: HistoryPoint[]; categories: Record<string, HistoryPoint[]>; cdi: CdiEntry[] }> {
  const [{ history, categories }, cdi] = await Promise.all([readHistory(db, userId), readCdi(db)])
  return {
    history: weekly(history),
    categories: Object.fromEntries(Object.entries(categories).map(([k, v]) => [k, weekly(v)])),
    cdi: cdi.map((r) => ({ date: r.date, rateDaily: r.rateDaily })),
  }
}
