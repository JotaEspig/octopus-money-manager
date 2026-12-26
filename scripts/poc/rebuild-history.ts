/**
 * PoC — reconstruir o histórico do patrimônio SEM a planilha.
 *
 *   npx tsx scripts/poc/rebuild-history.ts
 *
 * Pergunta: se o app ficar fechado por semanas, dá para recalcular o que
 * faltou quando ele abrir? Para cada snapshot da aba Histórico, recalcula o
 * patrimônio daquela data só com:
 *
 *   - o livro de operações (posição na data);
 *   - fechamentos históricos do Yahoo Finance (ações, ETFs) e câmbio USD/BRL;
 *   - CDI e IPCA do Banco Central (SGS), para marcar a renda fixa na curva
 *     com `markToCurve` do domínio — a mesma regra do Apps Script.
 *
 * A planilha entra só como ENTRADA (operações, cadastro) e GABARITO (Histórico).
 * Às fontes externas vão só tickers e datas.
 */
import { netValue } from '@/investments/domain/average-cost'
import { markToCurve, type CdiEntry } from '@/investments/domain/fixed-income'
import type { IpcaEntry } from '@/investments/domain/inflation'
import type { Asset, AssetClass, FixedIncomeContract, Trade } from '@/investments/domain/types'
import { ASSET_CLASS_LABELS } from '@/investments/domain/types'
import { readPerformanceSeries, readPortfolioData } from '@/investments/sheets/repositories'
import { cliContext } from '@/sheets/cli-auth'

const UA = 'Mozilla/5.0 (X11; Linux x86_64) octopus-poc'
let requests = 0

// ---------------------------------------------------------------------------
// Fontes externas

/** Fechamentos diários do Yahoo por data LOCAL da bolsa. */
async function yahooCloses(ticker: string, from: string, to: string): Promise<Map<string, number>> {
  const p1 = Math.floor(Date.parse(`${from}T00:00:00Z`) / 1000)
  const p2 = Math.floor(Date.parse(`${to}T23:59:59Z`) / 1000)
  requests += 1
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?period1=${p1}&period2=${p2}&interval=1d`, {
    headers: { 'User-Agent': UA },
  })
  const body = (await res.json()) as {
    chart: { result: { meta: { gmtoffset: number }; timestamp: number[]; indicators: { quote: { close: (number | null)[] }[] } }[] | null; error: unknown }
  }
  const r = body.chart.result?.[0]
  if (!r) throw new Error(`Yahoo sem dados para ${ticker}: ${JSON.stringify(body.chart.error)}`)
  const closes = new Map<string, number>()
  r.timestamp.forEach((ts, i) => {
    const close = r.indicators.quote[0]!.close[i]
    if (close !== null && close !== undefined) closes.set(new Date((ts + r.meta.gmtoffset) * 1000).toISOString().slice(0, 10), close)
  })
  return closes
}

const br = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`

async function sgs(series: number, from: string, to: string): Promise<{ data: string; valor: string }[]> {
  requests += 1
  const res = await fetch(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.${series}/dados?formato=json&dataInicial=${br(from)}&dataFinal=${br(to)}`)
  return (await res.json()) as { data: string; valor: string }[]
}
const fromBr = (d: string) => `${d.slice(6, 10)}-${d.slice(3, 5)}-${d.slice(0, 2)}`

/** Último valor com data ≤ `date` (fim de semana e feriado usam o pregão anterior). */
function asOf(series: Map<string, number>, date: string): number | null {
  let best: string | null = null
  for (const d of series.keys()) if (d <= date && (best === null || d > best)) best = d
  return best === null ? null : series.get(best)!
}

/**
 * Tickers do Yahoo a tentar, na ordem: o da bolsa do cadastro (a mesma regra do
 * `tickerFor` do Apps Script) e depois as outras bolsas da mesma moeda. O
 * GOOGLEFINANCE acha "VUAA" mesmo cadastrado como EUA; o Yahoo exige `VUAA.L`.
 */
function yahooCandidates(asset: Asset): string[] {
  const exchange = asset.exchange || (asset.currency === 'BRL' ? 'b3' : 'us')
  const of = (e: string) => (e === 'b3' ? `${asset.symbol}.SA` : e === 'lse' ? `${asset.symbol}.L` : asset.symbol)
  const others = asset.currency === 'BRL' ? [] : ['us', 'lse'].filter((e) => e !== exchange)
  return [of(exchange), ...others.map(of)]
}

const resolved: string[] = []
async function closesFor(asset: Asset, from: string, to: string): Promise<Map<string, number>> {
  const [primary, ...rest] = yahooCandidates(asset)
  for (const ticker of [primary!, ...rest]) {
    try {
      const closes = await yahooCloses(ticker, from, to)
      if (ticker !== primary) resolved.push(`${asset.symbol}: cadastro diz ${primary}, achado como ${ticker}`)
      return closes
    } catch {
      // tenta a próxima bolsa
    }
  }
  throw new Error(`Yahoo não achou ${asset.symbol} em nenhuma bolsa (${[primary, ...rest].join(', ')}).`)
}

// ---------------------------------------------------------------------------
// Reconstrução

interface Valued {
  totalBRL: number
  byClass: Map<AssetClass, number>
  missing: string[]
}

function valueAt(
  date: string,
  trades: readonly Trade[],
  assets: Map<string, Asset>,
  contracts: Map<string, FixedIncomeContract>,
  closes: Map<string, Map<string, number>>,
  fx: Map<string, number>,
  cdi: readonly CdiEntry[],
  ipca: readonly IpcaEntry[],
): Valued {
  const byClass = new Map<AssetClass, number>()
  const add = (c: AssetClass, v: number) => byClass.set(c, (byClass.get(c) ?? 0) + v)
  const missing: string[] = []
  const upTo = trades.filter((t) => t.date <= date)

  // Renda fixa: cada aplicação marcada na curva desde a data dela; resgate sai pelo valor de face.
  const rfGross = new Map<string, number>()
  for (const t of upTo) {
    const contract = contracts.get(t.symbol)
    if (!contract || (t.kind !== 'buy' && t.kind !== 'sell')) continue
    const amount = netValue(t)
    const v =
      t.kind === 'buy'
        ? markToCurve({ principal: amount, indexer: contract.indexer, rate: contract.rate, issueDate: t.date, asOf: date, series: cdi, ipca })
        : -amount
    rfGross.set(t.symbol, (rfGross.get(t.symbol) ?? 0) + v)
  }
  for (const v of rfGross.values()) add('fixed_income', Math.max(0, v))

  // Ações/ETFs/FIIs: quantidade na data × fechamento × câmbio.
  const qty = new Map<string, number>()
  for (const t of upTo) {
    if (contracts.has(t.symbol)) continue
    if (t.kind === 'buy') qty.set(t.symbol, (qty.get(t.symbol) ?? 0) + t.quantity)
    else if (t.kind === 'sell') qty.set(t.symbol, (qty.get(t.symbol) ?? 0) - t.quantity)
  }
  for (const [symbol, q] of qty) {
    if (Math.abs(q) < 1e-9) continue
    const asset = assets.get(symbol)
    if (!asset) {
      missing.push(`${symbol} (sem cadastro)`)
      continue
    }
    const price = asOf(closes.get(symbol) ?? new Map(), date)
    if (price === null) {
      missing.push(`${symbol} (sem preço em ${date})`)
      continue
    }
    const rate = asset.currency === 'USD' ? (asOf(fx, date) ?? 0) : 1
    add(asset.assetClass, q * price * rate)
  }

  return { totalBRL: [...byClass.values()].reduce((s, v) => s + v, 0), byClass, missing }
}

// ---------------------------------------------------------------------------

const started = Date.now()
const ctx = cliContext('investments')
const [data, { history, categories }] = await Promise.all([readPortfolioData(ctx), readPerformanceSeries(ctx)])
const trades = [...data.trades].sort((a, b) => a.date.localeCompare(b.date))
const first = trades[0]?.date
const last = history.at(-1)?.date
if (!first || !last) throw new Error('Sem operações ou sem Histórico para comparar.')
const from = new Date(Date.parse(`${first}T00:00:00Z`) - 10 * 86_400_000).toISOString().slice(0, 10)
const sheetMs = Date.now() - started

const assets = new Map(data.assets.map((a) => [a.symbol, a]))
const contracts = new Map(data.contracts.map((c) => [c.symbol, c]))
const symbols = [...new Set(trades.filter((t) => !contracts.has(t.symbol)).map((t) => t.symbol))].filter((s) => assets.has(s))

const fetchStart = Date.now()
const [closesList, fx, cdiRows, ipcaRows] = await Promise.all([
  Promise.all(symbols.map(async (s) => [s, await closesFor(assets.get(s)!, from, last)] as const)),
  yahooCloses('BRL=X', from, last),
  sgs(12, from, last),
  sgs(433, `${from.slice(0, 7)}-01`, last),
])
const fetchMs = Date.now() - fetchStart
const closes = new Map(closesList)
const cdi: CdiEntry[] = cdiRows.map((r) => ({ date: fromBr(r.data), rateDaily: Number(r.valor) / 100 }))
const ipca: IpcaEntry[] = ipcaRows.map((r) => ({ month: fromBr(r.data).slice(0, 7), rateMonthly: Number(r.valor) / 100 }))

const fmt = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const pctf = (v: number) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(2)}%`

console.log(`\nPoC — histórico reconstruído sem a planilha (${history.length} snapshots, ${first} → ${last})`)
console.log(`Fontes: Yahoo (${symbols.length} ativos + câmbio), BCB (CDI ${cdi.length} dias, IPCA ${ipca.length} meses) · ${requests} requisições em ${fetchMs} ms (planilha: ${sheetMs} ms)\n`)
for (const r of resolved) console.log(`! ${r}`)
console.log('\nData         Planilha        Reconstruído    Diferença')

const diffs: number[] = []
let worst = { date: '', diff: 0 }
for (const point of history) {
  const v = valueAt(point.date, trades, assets, contracts, closes, fx, cdi, ipca)
  const diff = point.totalBRL ? v.totalBRL / point.totalBRL - 1 : 0
  diffs.push(Math.abs(diff))
  if (Math.abs(diff) > Math.abs(worst.diff)) worst = { date: point.date, diff }
  console.log(
    `${point.date}  ${fmt(point.totalBRL).padStart(14)}  ${fmt(v.totalBRL).padStart(14)}  ${pctf(diff).padStart(8)}${v.missing.length ? `  ! ${v.missing.join(', ')}` : ''}`,
  )
}

const mean = diffs.reduce((s, d) => s + d, 0) / diffs.length
const sorted = [...diffs].sort((a, b) => a - b)
console.log(`\nDiferença absoluta: média ${(mean * 100).toFixed(2)}% · mediana ${(sorted[Math.floor(sorted.length / 2)]! * 100).toFixed(2)}% · pior ${pctf(worst.diff)} em ${worst.date}`)

// Onde está a diferença: por classe, nos pontos acima de 0,5% e no último.
const notable = history.filter((p) => {
  const v = valueAt(p.date, trades, assets, contracts, closes, fx, cdi, ipca)
  return Math.abs(v.totalBRL / p.totalBRL - 1) > 0.005
})
for (const date of [...new Set([...notable.map((p) => p.date), last])]) {
  const v = valueAt(date, trades, assets, contracts, closes, fx, cdi, ipca)
  console.log(`\nPor classe em ${date}:`)
  for (const [cls, value] of v.byClass) {
    const sheet = categories[cls]?.find((p) => p.date === date)?.totalBRL
    console.log(
      `  ${ASSET_CLASS_LABELS[cls].padEnd(16)} planilha ${sheet === undefined ? '—'.padStart(12) : fmt(sheet).padStart(12)}  reconstruído ${fmt(value).padStart(12)}  ${sheet ? pctf(value / sheet - 1) : ''}`,
    )
  }
}
console.log('')
