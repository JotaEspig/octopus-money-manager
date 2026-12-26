import { and, eq, gte, inArray, max, min, sql } from 'drizzle-orm'
import type { DailyClose, RatePoint, SplitEvent } from '@/market/types'
import type { Db } from './client'
import { cdiRates, fxRates, instruments, ipcaRates, marketPrices, marketSeries, marketSplits } from './schema'

/**
 * Dados de mercado no banco: públicos, sem `user_id`, compartilhados entre
 * usuários. Preço gravado é o REAL do dia (ver `src/market/yahoo.ts`).
 */

export type MarketSeriesRow = typeof marketSeries.$inferSelect

export async function getSeries(db: Db, key: string): Promise<MarketSeriesRow | null> {
  const [row] = await db.select().from(marketSeries).where(eq(marketSeries.key, key))
  return row ?? null
}

export async function saveSeries(db: Db, row: { key: string; providerSymbol: string; currency: string; unitScale: number }): Promise<void> {
  await db
    .insert(marketSeries)
    .values(row)
    .onConflictDoUpdate({
      target: marketSeries.key,
      set: { providerSymbol: sql`excluded.provider_symbol`, currency: sql`excluded.currency`, unitScale: sql`excluded.unit_scale` },
    })
}

export async function markSeriesFetched(db: Db, key: string, until: string, error: string | null = null): Promise<void> {
  await db.update(marketSeries).set({ fetchedUntil: until, lastError: error }).where(eq(marketSeries.key, key))
}

export async function markSeriesError(db: Db, key: string, error: string): Promise<void> {
  await db.update(marketSeries).set({ lastError: error }).where(eq(marketSeries.key, key))
}

export async function linkInstrumentSeries(db: Db, userId: string, symbol: string, key: string): Promise<void> {
  await db
    .update(instruments)
    .set({ seriesKey: key })
    .where(and(eq(instruments.userId, userId), eq(instruments.symbol, symbol)))
}

/** Grava fechamentos; o mesmo dia regravado é substituído (pregão de hoje ainda aberto, correção da fonte). */
export async function savePrices(db: Db, key: string, closes: readonly DailyClose[], source: string, fetchedAt: string): Promise<void> {
  for (let i = 0; i < closes.length; i += 300) {
    const chunk = closes.slice(i, i + 300)
    await db
      .insert(marketPrices)
      .values(chunk.map((c) => ({ seriesKey: key, date: c.date, close: c.close, source, fetchedAt })))
      .onConflictDoUpdate({
        target: [marketPrices.seriesKey, marketPrices.date],
        set: { close: sql`excluded.close`, source: sql`excluded.source`, fetchedAt: sql`excluded.fetched_at` },
      })
  }
}

/** Primeiro dia com preço guardado (para saber se uma data nova cai antes do que já temos). */
export async function firstPriceDate(db: Db, key: string): Promise<string | null> {
  const [row] = await db.select({ d: min(marketPrices.date) }).from(marketPrices).where(eq(marketPrices.seriesKey, key))
  return row?.d ?? null
}

export async function saveSplits(db: Db, key: string, splits: readonly SplitEvent[]): Promise<void> {
  if (splits.length === 0) return
  await db
    .insert(marketSplits)
    .values(splits.map((s) => ({ seriesKey: key, ...s })))
    .onConflictDoNothing()
}

/** Fechamentos por série, em ordem de data (desde `from`, se vier). */
export async function readPrices(db: Db, keys: readonly string[], from?: string): Promise<Map<string, DailyClose[]>> {
  const out = new Map<string, DailyClose[]>(keys.map((k) => [k, []]))
  if (keys.length === 0) return out
  const rows = await db
    .select({ key: marketPrices.seriesKey, date: marketPrices.date, close: marketPrices.close })
    .from(marketPrices)
    .where(from ? and(inArray(marketPrices.seriesKey, [...keys]), gte(marketPrices.date, from)) : inArray(marketPrices.seriesKey, [...keys]))
    .orderBy(marketPrices.date)
  for (const r of rows) out.get(r.key)!.push({ date: r.date, close: r.close })
  return out
}

export async function readSplits(db: Db, keys: readonly string[]): Promise<Map<string, SplitEvent[]>> {
  const out = new Map<string, SplitEvent[]>(keys.map((k) => [k, []]))
  if (keys.length === 0) return out
  const rows = await db.select().from(marketSplits).where(inArray(marketSplits.seriesKey, [...keys])).orderBy(marketSplits.date)
  for (const r of rows) out.get(r.seriesKey)!.push({ date: r.date, numerator: r.numerator, denominator: r.denominator })
  return out
}

// ---------------------------------------------------------------------------
// CDI, IPCA, câmbio

export async function saveCdi(db: Db, points: readonly RatePoint[]): Promise<void> {
  for (let i = 0; i < points.length; i += 400) {
    await db
      .insert(cdiRates)
      .values(points.slice(i, i + 400).map((p) => ({ date: p.date, rateDaily: p.value })))
      .onConflictDoUpdate({ target: cdiRates.date, set: { rateDaily: sql`excluded.rate_daily` } })
  }
}

export async function saveIpca(db: Db, points: readonly RatePoint[]): Promise<void> {
  if (points.length === 0) return
  await db
    .insert(ipcaRates)
    .values(points.map((p) => ({ month: p.date.slice(0, 7), rateMonthly: p.value, provisional: false })))
    .onConflictDoUpdate({ target: ipcaRates.month, set: { rateMonthly: sql`excluded.rate_monthly`, provisional: sql`excluded.provisional` } })
}

export async function saveFx(db: Db, currency: string, points: readonly RatePoint[], source: string): Promise<void> {
  for (let i = 0; i < points.length; i += 400) {
    await db
      .insert(fxRates)
      .values(points.slice(i, i + 400).map((p) => ({ currency, date: p.date, rateBrl: p.value, source })))
      .onConflictDoUpdate({ target: [fxRates.currency, fxRates.date], set: { rateBrl: sql`excluded.rate_brl`, source: sql`excluded.source` } })
  }
}

export async function readCdi(db: Db, from?: string): Promise<{ date: string; rateDaily: number }[]> {
  return db.select().from(cdiRates).where(from ? gte(cdiRates.date, from) : undefined).orderBy(cdiRates.date)
}

export async function readIpca(db: Db): Promise<{ month: string; rateMonthly: number }[]> {
  return db.select({ month: ipcaRates.month, rateMonthly: ipcaRates.rateMonthly }).from(ipcaRates).orderBy(ipcaRates.month)
}

export async function readFx(db: Db, currency: string, from?: string): Promise<RatePoint[]> {
  const rows = await db
    .select({ date: fxRates.date, value: fxRates.rateBrl })
    .from(fxRates)
    .where(from ? and(eq(fxRates.currency, currency), gte(fxRates.date, from)) : eq(fxRates.currency, currency))
    .orderBy(fxRates.date)
  return rows
}

export async function firstCdiDate(db: Db): Promise<string | null> {
  const [row] = await db.select({ d: min(cdiRates.date) }).from(cdiRates)
  return row?.d ?? null
}

export async function firstIpcaMonth(db: Db): Promise<string | null> {
  const [row] = await db.select({ m: min(ipcaRates.month) }).from(ipcaRates)
  return row?.m ?? null
}

/** Último dia gravado de cada série de taxa (para buscar só o que falta). */
export async function lastCdiDate(db: Db): Promise<string | null> {
  const [row] = await db.select({ d: max(cdiRates.date) }).from(cdiRates)
  return row?.d ?? null
}

export async function lastIpcaMonth(db: Db): Promise<string | null> {
  const [row] = await db.select({ m: max(ipcaRates.month) }).from(ipcaRates)
  return row?.m ?? null
}

export async function lastFxDate(db: Db, currency: string): Promise<string | null> {
  const [row] = await db.select({ d: max(fxRates.date) }).from(fxRates).where(eq(fxRates.currency, currency))
  return row?.d ?? null
}
