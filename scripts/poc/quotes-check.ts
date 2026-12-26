/**
 * PoC — o Yahoo Finance serve de fonte de cotações fora do Sheets?
 *
 *   npx tsx scripts/poc/quotes-check.ts
 *
 * 1. Ativos da carteira: fechamento do Yahoo × cotação que o GOOGLEFINANCE
 *    gravou na planilha (referência independente).
 * 2. Amostra de ativos PÚBLICOS em várias bolsas: o Yahoo acha? Em que moeda?
 *    O último pregão é recente? Há buracos no mês? Na B3, confere com o brapi
 *    (sem token, só PETR4, VALE3, MGLU3 e ITUB4).
 *
 * Às fontes externas vão só tickers.
 */
import { readPortfolioData } from '@/investments/sheets/repositories'
import { cliContext } from '@/sheets/cli-auth'

const UA = 'Mozilla/5.0 (X11; Linux x86_64) octopus-poc'

interface YahooQuote {
  ticker: string
  currency: string
  exchange: string
  lastDate: string
  lastClose: number
  marketPrice: number
  /** Pregões no último mês. */
  sessions: number
}

async function yahoo(ticker: string): Promise<YahooQuote | null> {
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=1mo&interval=1d`, { headers: { 'User-Agent': UA } })
  const body = (await res.json().catch(() => null)) as {
    chart?: {
      result:
        | { meta: { currency: string; exchangeName: string; gmtoffset: number; regularMarketPrice: number }; timestamp?: number[]; indicators: { quote: { close: (number | null)[] }[] } }[]
        | null
    }
  } | null
  const r = body?.chart?.result?.[0]
  if (!r?.timestamp?.length) return null
  const closes = r.indicators.quote[0]!.close
  let i = closes.length - 1
  while (i > 0 && (closes[i] === null || closes[i] === undefined)) i -= 1
  return {
    ticker,
    currency: r.meta.currency,
    exchange: r.meta.exchangeName,
    lastDate: new Date((r.timestamp[i]! + r.meta.gmtoffset) * 1000).toISOString().slice(0, 10),
    lastClose: closes[i]!,
    marketPrice: r.meta.regularMarketPrice,
    sessions: closes.filter((c) => c !== null && c !== undefined).length,
  }
}

async function brapi(symbol: string): Promise<number | null> {
  const res = await fetch(`https://brapi.dev/api/quote/${symbol}`)
  const body = (await res.json().catch(() => null)) as { results?: { regularMarketPrice: number }[] } | null
  return body?.results?.[0]?.regularMarketPrice ?? null
}

const today = new Date().toISOString().slice(0, 10)
const daysSince = (iso: string) => Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${iso}T00:00:00Z`)) / 86_400_000)
const pct = (v: number) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(2)}%`
const num = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 4 })

// ---------------------------------------------------------------------------
// 1. Carteira × GOOGLEFINANCE

const data = await readPortfolioData(cliContext('investments'))
console.log('\n1) Carteira: Yahoo × GOOGLEFINANCE (cotação gravada na planilha)\n')
console.log('Ativo    Bolsa (cadastro)  Ticker Yahoo   Moeda  Último pregão   Yahoo        Planilha     Dif.')
for (const asset of data.assets) {
  const exchange = asset.exchange || (asset.currency === 'BRL' ? 'b3' : 'us')
  const candidates = exchange === 'b3' ? [`${asset.symbol}.SA`] : exchange === 'lse' ? [`${asset.symbol}.L`, asset.symbol] : [asset.symbol, `${asset.symbol}.L`]
  let q: YahooQuote | null = null
  for (const c of candidates) if ((q = await yahoo(c))) break
  const sheet = data.quotes.get(asset.symbol)
  if (!q) {
    console.log(`${asset.symbol.padEnd(8)} ${exchange.padEnd(17)} NÃO ENCONTRADO (${candidates.join(', ')})`)
    continue
  }
  const diff = sheet ? q.lastClose / sheet - 1 : NaN
  console.log(
    `${asset.symbol.padEnd(8)} ${exchange.padEnd(17)} ${q.ticker.padEnd(14)} ${q.currency.padEnd(6)} ${q.lastDate} (${q.exchange})`.padEnd(78) +
      `${num(q.lastClose).padStart(10)}   ${sheet === undefined ? '—'.padStart(10) : num(sheet).padStart(10)}   ${Number.isNaN(diff) ? '' : pct(diff)}${q.ticker !== candidates[0] ? '  ! bolsa do cadastro errada' : ''}${asset.currency !== q.currency ? `  ! moeda ${q.currency} ≠ cadastro ${asset.currency}` : ''}`,
  )
}

// ---------------------------------------------------------------------------
// 2. Outras bolsas (amostra pública)

const SAMPLE: { ticker: string; venue: string; note?: string }[] = [
  { ticker: 'PETR4.SA', venue: 'B3 ação', note: 'brapi' },
  { ticker: 'VALE3.SA', venue: 'B3 ação', note: 'brapi' },
  { ticker: 'ITUB4.SA', venue: 'B3 ação', note: 'brapi' },
  { ticker: 'MGLU3.SA', venue: 'B3 ação', note: 'brapi' },
  { ticker: 'HGLG11.SA', venue: 'B3 FII' },
  { ticker: 'BOVA11.SA', venue: 'B3 ETF' },
  { ticker: 'AAPL34.SA', venue: 'B3 BDR' },
  { ticker: 'AAPL', venue: 'NASDAQ' },
  { ticker: 'BRK-B', venue: 'NYSE (classe B)' },
  { ticker: 'SPY', venue: 'NYSE Arca' },
  { ticker: 'VUAA.L', venue: 'Londres (USD)' },
  { ticker: 'CSPX.L', venue: 'Londres (USD)' },
  { ticker: 'VUSA.L', venue: 'Londres (GBP)' },
  { ticker: 'VWCE.DE', venue: 'Xetra' },
  { ticker: 'SAP.DE', venue: 'Xetra' },
  { ticker: 'IWDA.AS', venue: 'Euronext Amsterdã' },
  { ticker: 'MC.PA', venue: 'Euronext Paris' },
  { ticker: 'NESN.SW', venue: 'SIX Suíça' },
  { ticker: 'SHOP.TO', venue: 'Toronto' },
  { ticker: '7203.T', venue: 'Tóquio' },
  { ticker: '0700.HK', venue: 'Hong Kong' },
  { ticker: 'BHP.AX', venue: 'Austrália' },
]

console.log(`\n2) Outras bolsas (amostra pública, hoje ${today})\n`)
console.log('Ticker      Bolsa               Moeda  Último pregão     Pregões/mês  Fechamento    Checagem')
for (const s of SAMPLE) {
  const q = await yahoo(s.ticker)
  if (!q) {
    console.log(`${s.ticker.padEnd(11)} ${s.venue.padEnd(19)} NÃO ENCONTRADO`)
    continue
  }
  const checks: string[] = []
  const stale = daysSince(q.lastDate)
  checks.push(stale <= 4 ? 'atual' : `! ${stale} dias sem pregão`)
  if (q.currency === 'GBp' || q.currency === 'ZAc' || q.currency === 'ILA') checks.push(`! em centavos (${q.currency}): dividir por 100`)
  if (s.note === 'brapi') {
    const b = await brapi(s.ticker.replace('.SA', ''))
    checks.push(b === null ? 'brapi indisponível' : `brapi ${num(b)} (${pct(q.marketPrice / b - 1)})`)
  }
  console.log(`${s.ticker.padEnd(11)} ${s.venue.padEnd(19)} ${q.currency.padEnd(6)} ${q.lastDate} (${q.exchange.padEnd(4)})  ${String(q.sessions).padStart(5)}      ${num(q.lastClose).padStart(10)}    ${checks.join(' · ')}`)
}
console.log('')
