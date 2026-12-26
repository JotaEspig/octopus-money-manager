import { getJson, localDate, type HttpOptions } from './http'
import type { DailyClose, PriceSeries, SplitEvent } from './types'

/**
 * Yahoo Finance (API não oficial do gráfico) — fonte principal de fechamentos.
 *
 * Dois cuidados que a PoC mostrou:
 * - o fechamento vem AJUSTADO por desdobramento (NVDA antes do 10:1 aparece
 *   dividido por 10). Com `events=split` dá para desfazer: preço real =
 *   ajustado × produto das proporções dos desdobramentos POSTERIORES ao dia.
 *   Por isso o pedido sempre vai até hoje (`fetchYahooSeries`), para trazer
 *   todos os desdobramentos que já ajustaram os preços pedidos;
 * - algumas bolsas cotam em centavos (GBp em Londres, ZAc, ILA).
 */

/** Moedas que a fonte publica em centavos: [moeda inteira, escala]. */
const MINOR_UNITS: Record<string, [string, number]> = {
  GBp: ['GBP', 0.01],
  GBX: ['GBP', 0.01],
  ZAc: ['ZAR', 0.01],
  ILA: ['ILS', 0.01],
}

interface ChartResponse {
  chart?: {
    result?:
      | {
          meta: { currency?: string; exchangeTimezoneName?: string }
          timestamp?: number[]
          indicators: { quote: { close?: (number | null)[] }[] }
          events?: { splits?: Record<string, { date: number; numerator: number; denominator: number }> }
        }[]
      | null
    error?: { code?: string; description?: string } | null
  }
}

/** Resposta do Yahoo → série normalizada; `null` se o ticker não existe. */
export function parseYahooChart(body: unknown, providerSymbol: string): PriceSeries | null {
  const result = (body as ChartResponse | null)?.chart?.result?.[0]
  if (!result) return null
  const timeZone = result.meta.exchangeTimezoneName ?? 'UTC'
  const [currency, unitScale] = MINOR_UNITS[result.meta.currency ?? ''] ?? [result.meta.currency ?? '', 1]

  const splits: SplitEvent[] = Object.values(result.events?.splits ?? {})
    .map((s) => ({ date: localDate(s.date, timeZone), numerator: s.numerator, denominator: s.denominator }))
    .filter((s) => s.numerator > 0 && s.denominator > 0)
    .sort((a, b) => a.date.localeCompare(b.date))

  const raw = result.indicators.quote[0]?.close ?? []
  const byDate = new Map<string, number>()
  ;(result.timestamp ?? []).forEach((ts, i) => {
    const close = raw[i]
    if (close === null || close === undefined || !Number.isFinite(close)) return
    // Último valor do dia vence (o Yahoo às vezes repete o pregão corrente).
    byDate.set(localDate(ts, timeZone), close)
  })

  const closes: DailyClose[] = [...byDate]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, adjusted]) => ({ date, close: round(adjusted * unadjustFactor(splits, date) * unitScale) }))

  return { providerSymbol, currency, unitScale, closes, splits, source: 'yahoo' }
}

/** Quanto multiplicar o preço ajustado de `date` para ter o real: desdobramentos depois dele. */
export function unadjustFactor(splits: readonly SplitEvent[], date: string): number {
  return splits.filter((s) => s.date > date).reduce((f, s) => f * (s.numerator / s.denominator), 1)
}

/** Fechamentos de `from` até HOJE (sempre até hoje: ver o comentário do módulo). */
export async function fetchYahooSeries(providerSymbol: string, from: string, options: HttpOptions & { now?: Date } = {}): Promise<PriceSeries | null> {
  const period1 = Math.floor(Date.parse(`${from}T00:00:00Z`) / 1000) - 86_400
  const period2 = Math.floor((options.now ?? new Date()).getTime() / 1000) + 86_400
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(providerSymbol)}?period1=${period1}&period2=${period2}&interval=1d&events=split`
  const { status, body } = await getJson(url, options)
  if (status === 404) return null
  const series = parseYahooChart(body, providerSymbol)
  return series && { ...series, closes: series.closes.filter((c) => c.date >= from) }
}

function round(value: number): number {
  return Math.round(value * 1e6) / 1e6
}
