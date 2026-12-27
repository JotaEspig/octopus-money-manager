import { and, eq, isNull, ne, sql } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { accounts, transactions } from '@/db/schema'
import { readInvestments } from '@/db/investments'
import {
  firstCdiDate,
  firstIpcaMonth,
  firstPriceDate,
  getSeries,
  lastCdiDate,
  lastFxDate,
  lastIpcaMonth,
  linkInstrumentSeries,
  markSeriesError,
  markSeriesFetched,
  saveCdi,
  saveFx,
  saveIpca,
  savePrices,
  saveSeries,
  saveSplits,
} from '@/db/market'
import type { Asset, Exchange } from '@/investments/domain/types'
import { fetchCdi, fetchIpca, fetchPtax } from './bcb'
import { fetchBrapiSeries } from './brapi'
import { localDate, type FetchLike, type HttpOptions } from './http'
import { seriesKey, venueCandidates, venueOf, yahooSymbol } from './tickers'
import type { PriceSeries } from './types'
import { fetchYahooSeries } from './yahoo'

/**
 * Busca no mercado SÓ o que falta e grava no banco. É a etapa 2 da
 * recuperação ao abrir (`docs/plano-migracao-banco.md`): rodar duas vezes no
 * mesmo dia não faz requisição nova para o passado.
 *
 * - Fechamentos: Yahoo; na B3, brapi de reserva. O último dia gravado é sempre
 *   buscado de novo (o pregão de hoje pode ainda não ter fechado).
 * - CDI e IPCA: Banco Central. O IPCA rebusca o último mês gravado.
 * - Câmbio: PTAX (oficial, a mesma do formulário de operação); Yahoo de reserva.
 */

export interface MarketDeps {
  fetch?: FetchLike
  /** "Agora" — os testes fixam. */
  now?: Date
  backoffMs?: number
  brapiToken?: string
  timeZone?: string
}

export interface SyncReport {
  requests: number
  /** Séries atualizadas: `chave → fechamentos gravados`. */
  prices: Record<string, number>
  cdi: number
  ipca: number
  fx: Record<string, number>
  /** Avisos para a tela (ex.: bolsa do cadastro diferente da encontrada). */
  warnings: string[]
}

function context(deps: MarketDeps) {
  let requests = 0
  const base = deps.fetch ?? globalThis.fetch
  const fetch: FetchLike = (url, init) => {
    requests += 1
    return base(url, init)
  }
  const http: HttpOptions = { fetch, ...(deps.backoffMs !== undefined ? { backoffMs: deps.backoffMs } : {}) }
  const now = deps.now ?? new Date()
  const today = localDate(Math.floor(now.getTime() / 1000), deps.timeZone ?? 'America/Sao_Paulo')
  return { http, now, today, requests: () => requests }
}

const previousDay = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
const nextDay = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
/**
 * Preços são buscados desde uma semana ANTES da data pedida: operação num
 * feriado precisa do pregão anterior, e o primeiro preço guardado fica sempre
 * antes dela (senão a cobertura nunca pareceria completa).
 */
const PRICE_LOOKBACK_DAYS = 7
const lookback = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) - PRICE_LOOKBACK_DAYS * 86_400_000).toISOString().slice(0, 10)

async function fetchSeries(symbol: string, venue: Exchange, from: string, ctx: ReturnType<typeof context>, deps: MarketDeps): Promise<PriceSeries | null> {
  try {
    const yahoo = await fetchYahooSeries(yahooSymbol(symbol, venue), from, { ...ctx.http, now: ctx.now })
    if (yahoo) return yahoo
  } catch (error) {
    if (venue !== 'b3') throw error
  }
  if (venue === 'b3') return fetchBrapiSeries(symbol, from, { ...ctx.http, now: ctx.now, ...(deps.brapiToken ? { token: deps.brapiToken } : {}) })
  return null
}

/**
 * Acha a série de um ativo (tentando as bolsas candidatas), grava os
 * fechamentos desde `from` e liga o ativo à série. Devolve a chave e avisos.
 */
export async function syncAssetPrices(
  db: Db,
  userId: string,
  asset: Asset & { seriesKey?: string | null },
  from: string,
  deps: MarketDeps = {},
  ctx = context(deps),
): Promise<{ key: string | null; saved: number; warnings: string[] }> {
  const warnings: string[] = []
  const fetchedAt = ctx.now.toISOString()

  // Série já conhecida: busca só do último dia gravado em diante.
  if (asset.seriesKey) {
    const known = await getSeries(db, asset.seriesKey)
    if (known) {
      // Data anterior ao primeiro preço guardado (operação retroativa): busca desde ela.
      const earliest = await firstPriceDate(db, known.key)
      const covered = earliest !== null && earliest <= from && known.fetchedUntil !== null
      if (covered && known.fetchedUntil! >= ctx.today) return { key: known.key, saved: 0, warnings }
      const start = covered ? known.fetchedUntil! : lookback(from)
      const venue = known.key.split('@')[1] as Exchange
      try {
        const series = await fetchSeries(asset.symbol, venue, start, ctx, deps)
        if (!series) {
          await markSeriesError(db, known.key, `Sem dados na fonte para ${known.providerSymbol}`)
          return { key: known.key, saved: 0, warnings: [`${asset.symbol}: a fonte não devolveu preços (${known.providerSymbol}).`] }
        }
        await savePrices(db, known.key, series.closes, series.source, fetchedAt)
        await saveSplits(db, known.key, series.splits)
        await markSeriesFetched(db, known.key, ctx.today)
        return { key: known.key, saved: series.closes.length, warnings }
      } catch (error) {
        await markSeriesError(db, known.key, error instanceof Error ? error.message : String(error))
        throw error
      }
    }
  }

  // Primeira vez: descobre em qual bolsa a fonte acha o ativo.
  const candidates = venueCandidates(asset)
  for (const venue of candidates) {
    const series = await fetchSeries(asset.symbol, venue, lookback(from), ctx, deps)
    if (!series) continue
    const key = seriesKey(asset.symbol, venue)
    await saveSeries(db, { key, providerSymbol: series.providerSymbol, currency: series.currency, unitScale: series.unitScale })
    await savePrices(db, key, series.closes, series.source, fetchedAt)
    await saveSplits(db, key, series.splits)
    await markSeriesFetched(db, key, ctx.today)
    await linkInstrumentSeries(db, userId, asset.symbol, key)
    if (venue !== venueOf(asset)) {
      warnings.push(`${asset.symbol}: cadastrado na bolsa "${venueOf(asset)}", mas só foi encontrado em "${venue}" (${series.providerSymbol}). Vale corrigir o cadastro.`)
    }
    if (series.currency !== asset.currency) {
      warnings.push(`${asset.symbol}: a fonte cota em ${series.currency}, o cadastro diz ${asset.currency}.`)
    }
    return { key, saved: series.closes.length, warnings }
  }
  warnings.push(`${asset.symbol}: nenhuma fonte encontrou o ativo (${candidates.map((v) => yahooSymbol(asset.symbol, v)).join(', ')}).`)
  return { key: null, saved: 0, warnings }
}

/**
 * CDI de `from` até hoje, buscando só os trechos que faltam: antes do primeiro
 * dia gravado (aplicação retroativa) e depois do último.
 */
export async function syncCdi(db: Db, from: string, deps: MarketDeps = {}, ctx = context(deps)): Promise<number> {
  const [first, last] = await Promise.all([firstCdiDate(db), lastCdiDate(db)])
  const ranges: [string, string][] = []
  if (!first || !last) ranges.push([from, ctx.today])
  else {
    if (from < first) ranges.push([from, previousDay(first)])
    if (nextDay(last) <= ctx.today) ranges.push([nextDay(last), ctx.today])
  }
  let saved = 0
  for (const [start, end] of ranges) {
    const points = await fetchCdi(start, end, ctx.http)
    await saveCdi(db, points)
    saved += points.length
  }
  return saved
}

/**
 * IPCA desde `from`. O IPCA do mês M só sai no mês M+1: com o mês anterior ao
 * atual já gravado, não há nada novo para buscar. Faltando algo, rebusca a
 * série desde `from` — é mensal, uma requisição cobre anos.
 */
export async function syncIpca(db: Db, from: string, deps: MarketDeps = {}, ctx = context(deps)): Promise<number> {
  const [first, last] = await Promise.all([firstIpcaMonth(db), lastIpcaMonth(db)])
  const [y, m] = ctx.today.slice(0, 7).split('-').map(Number) as [number, number]
  const previousMonth = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
  if (first && last && first <= from.slice(0, 7) && last >= previousMonth) return 0
  const points = await fetchIpca(from, ctx.today, ctx.http)
  await saveIpca(db, points)
  return points.length
}

/** Câmbio (reais por unidade) de `from` até hoje: PTAX, com Yahoo de reserva. */
export async function syncFx(db: Db, currency: string, from: string, deps: MarketDeps = {}, ctx = context(deps)): Promise<number> {
  if (currency === 'BRL') return 0
  const last = await lastFxDate(db, currency)
  const start = last && last >= from ? nextDay(last) : from
  if (start > ctx.today) return 0
  let points = await fetchPtax(currency, start, ctx.today, ctx.http).catch(() => [])
  let source = 'ptax'
  // Sem PTAX num intervalo com dias úteis (moeda que o BCB não publica, ou fora do ar): Yahoo.
  const weekdays = countWeekdays(start, ctx.today)
  if (points.length === 0 && weekdays >= 2) {
    const yahoo = await fetchYahooSeries(`${currency}BRL=X`, start, { ...ctx.http, now: ctx.now }).catch(() => null)
    if (yahoo) {
      points = yahoo.closes.map((c) => ({ date: c.date, value: c.close }))
      source = 'yahoo'
    }
  }
  await saveFx(db, currency, points, source)
  return points.length
}

function countWeekdays(from: string, to: string): number {
  let n = 0
  for (let d = from; d <= to; d = nextDay(d)) {
    const day = new Date(`${d}T00:00:00Z`).getUTCDay()
    if (day !== 0 && day !== 6) n += 1
  }
  return n
}

/** Moedas estrangeiras das contas do Finanças e a data do 1º lançamento em cada uma. */
async function foreignAccountStarts(db: Db, userId: string): Promise<Map<string, string>> {
  const rows = await db
    .select({ currency: accounts.currency, first: sql<string | null>`min(${transactions.date})` })
    .from(accounts)
    .leftJoin(
      transactions,
      and(eq(transactions.userId, accounts.userId), isNull(transactions.deletedAt), sql`(${transactions.accountId} = ${accounts.id} OR ${transactions.toAccountId} = ${accounts.id})`),
    )
    .where(and(eq(accounts.userId, userId), ne(accounts.currency, 'BRL')))
    .groupBy(accounts.currency)
  const out = new Map<string, string>()
  for (const r of rows) out.set(r.currency, r.first ?? new Date().toISOString().slice(0, 10))
  return out
}

/**
 * Tudo o que a carteira de um usuário precisa, desde a primeira operação de
 * cada coisa: fechamentos dos ativos listados, CDI/IPCA (se há renda fixa) e
 * câmbio das moedas usadas. Falha de uma série vira aviso; as outras seguem.
 */
export async function syncMarketForUser(db: Db, userId: string, deps: MarketDeps = {}): Promise<SyncReport> {
  const ctx = context(deps)
  const data = await readInvestments(db, userId)
  const instrumentRows = await db.query.instruments.findMany({ where: (t, { eq }) => eq(t.userId, userId) })
  const seriesOf = new Map(instrumentRows.map((r) => [r.symbol, r.seriesKey]))

  const firstTrade = new Map<string, string>()
  for (const t of data.trades) if (!firstTrade.has(t.symbol) || t.date < firstTrade.get(t.symbol)!) firstTrade.set(t.symbol, t.date)

  const report: SyncReport = { requests: 0, prices: {}, cdi: 0, ipca: 0, fx: {}, warnings: [] }

  for (const asset of data.assets) {
    const from = firstTrade.get(asset.symbol)
    if (!from) continue
    try {
      const r = await syncAssetPrices(db, userId, { ...asset, seriesKey: seriesOf.get(asset.symbol) ?? null }, from, deps, ctx)
      if (r.key) report.prices[r.key] = r.saved
      report.warnings.push(...r.warnings)
    } catch (error) {
      report.warnings.push(`${asset.symbol}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  const fixedIncomeStart = data.contracts
    .map((c) => firstTrade.get(c.symbol))
    .filter((d): d is string => Boolean(d))
    .sort()[0]
  if (fixedIncomeStart) {
    try {
      report.cdi = await syncCdi(db, fixedIncomeStart, deps, ctx)
      report.ipca = await syncIpca(db, fixedIncomeStart, deps, ctx)
    } catch (error) {
      report.warnings.push(`CDI/IPCA: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  // Câmbio: moedas dos ativos (desde a 1ª operação) e das contas do Finanças
  // (desde o 1º lançamento da conta) — o patrimônio converte conta em dólar.
  const fxFrom = new Map<string, string>()
  const earliest = (currency: string, date: string | undefined) => {
    if (!date || currency === 'BRL') return
    const current = fxFrom.get(currency)
    if (!current || date < current) fxFrom.set(currency, date)
  }
  for (const a of data.assets) earliest(a.currency, firstTrade.get(a.symbol))
  for (const [currency, date] of await foreignAccountStarts(db, userId)) earliest(currency, date)
  for (const [currency, from] of fxFrom) {
    try {
      report.fx[currency] = await syncFx(db, currency, from, deps, ctx)
    } catch (error) {
      report.warnings.push(`Câmbio ${currency}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  report.requests = ctx.requests()
  return report
}
