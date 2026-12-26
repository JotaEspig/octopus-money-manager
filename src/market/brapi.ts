import { getJson, localDate, type HttpOptions } from './http'
import type { PriceSeries } from './types'

/**
 * brapi — reserva para a B3 quando o Yahoo falha. Devolve o fechamento real
 * (o ajustado vem à parte, em `adjustedClose`). Sem token só libera PETR4,
 * VALE3, MGLU3 e ITUB4; com `BRAPI_TOKEN` (gratuito) libera o resto.
 */

interface BrapiResponse {
  results?: { symbol?: string; currency?: string; historicalDataPrice?: { date: number; close: number | null }[] }[]
  error?: boolean
  message?: string
}

export function parseBrapiQuote(body: unknown, symbol: string): PriceSeries | null {
  const r = (body as BrapiResponse | null)?.results?.[0]
  if (!r?.historicalDataPrice) return null
  const closes = r.historicalDataPrice
    .filter((p): p is { date: number; close: number } => typeof p.close === 'number' && Number.isFinite(p.close))
    .map((p) => ({ date: localDate(p.date, 'America/Sao_Paulo'), close: p.close }))
    .sort((a, b) => a.date.localeCompare(b.date))
  return { providerSymbol: symbol, currency: r.currency ?? 'BRL', unitScale: 1, closes, splits: [], source: 'brapi' }
}

/** Faixas que a brapi aceita; escolhe a menor que cobre de `from` até hoje. */
function rangeFor(from: string, now: Date): string {
  const days = (now.getTime() - Date.parse(`${from}T00:00:00Z`)) / 86_400_000
  return days <= 5 ? '5d' : days <= 28 ? '1mo' : days <= 88 ? '3mo' : days <= 178 ? '6mo' : days <= 360 ? '1y' : days <= 1800 ? '5y' : 'max'
}

export async function fetchBrapiSeries(
  symbol: string,
  from: string,
  options: HttpOptions & { now?: Date; token?: string } = {},
): Promise<PriceSeries | null> {
  const now = options.now ?? new Date()
  const token = options.token ?? process.env.BRAPI_TOKEN?.trim()
  const url = `https://brapi.dev/api/quote/${encodeURIComponent(symbol)}?range=${rangeFor(from, now)}&interval=1d${token ? `&token=${encodeURIComponent(token)}` : ''}`
  const { status, body } = await getJson(url, options)
  if (status !== 200) return null
  const series = parseBrapiQuote(body, symbol)
  return series && { ...series, closes: series.closes.filter((c) => c.date >= from) }
}
