import { getJson, type HttpOptions } from './http'
import type { RatePoint } from './types'

/**
 * Banco Central: CDI (SGS 12), IPCA (SGS 433) e PTAX. Séries oficiais,
 * abertas e históricas — é o que torna CDI, IPCA e câmbio 100% recuperáveis.
 */

const SGS_CDI = 12
const SGS_IPCA = 433
/** O SGS recusa consultas diárias acima de 10 anos; pedimos em fatias menores. */
const SGS_MAX_YEARS = 9

const br = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
const fromBr = (d: string) => `${d.slice(6, 10)}-${d.slice(3, 5)}-${d.slice(0, 2)}`

/** SGS → pontos com o valor em FRAÇÃO (o SGS publica em %). Resposta inválida vira lista vazia. */
export function parseSgs(body: unknown): RatePoint[] {
  if (!Array.isArray(body)) return []
  return body
    // `toPrecision` limpa o ruído do ponto flutuante: 0,82 / 100 = 0,0082, não 0,008199999…
    .map((row: { data?: string; valor?: string }) => ({ date: fromBr(String(row.data ?? '')), value: Number((Number(String(row.valor ?? '').replace(',', '.')) / 100).toPrecision(12)) }))
    .filter((p) => /^\d{4}-\d{2}-\d{2}$/.test(p.date) && Number.isFinite(p.value))
}

async function fetchSgs(series: number, from: string, to: string, options: HttpOptions): Promise<RatePoint[]> {
  const out: RatePoint[] = []
  let start = from
  while (start <= to) {
    const limit = `${Number(start.slice(0, 4)) + SGS_MAX_YEARS}${start.slice(4)}`
    const end = limit < to ? limit : to
    const { body } = await getJson(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.${series}/dados?formato=json&dataInicial=${br(start)}&dataFinal=${br(end)}`, options)
    out.push(...parseSgs(body))
    const next = new Date(Date.parse(`${end}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
    start = next
  }
  return out
}

/** CDI diário (fração ao dia) de `from` a `to`. */
export function fetchCdi(from: string, to: string, options: HttpOptions = {}): Promise<RatePoint[]> {
  return fetchSgs(SGS_CDI, from, to, options)
}

/** IPCA mensal (fração ao mês); `date` é o dia 1 do mês de referência. */
export function fetchIpca(from: string, to: string, options: HttpOptions = {}): Promise<RatePoint[]> {
  return fetchSgs(SGS_IPCA, `${from.slice(0, 7)}-01`, to, options)
}

interface PtaxResponse {
  value?: { cotacaoVenda?: number; dataHoraCotacao?: string; tipoBoletim?: string }[]
}

/** PTAX de venda do boletim de FECHAMENTO, um por dia útil. */
export function parsePtax(body: unknown): RatePoint[] {
  const rows = (body as PtaxResponse | null)?.value ?? []
  const byDate = new Map<string, number>()
  for (const r of rows) {
    if (r.tipoBoletim !== 'Fechamento' || typeof r.cotacaoVenda !== 'number' || !r.dataHoraCotacao) continue
    byDate.set(r.dataHoraCotacao.slice(0, 10), r.cotacaoVenda)
  }
  return [...byDate].sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date, value }))
}

/** Reais por unidade de `currency` (USD, EUR, GBP…), de `from` a `to`. */
export async function fetchPtax(currency: string, from: string, to: string, options: HttpOptions = {}): Promise<RatePoint[]> {
  const us = (iso: string) => `${iso.slice(5, 7)}-${iso.slice(8, 10)}-${iso.slice(0, 4)}`
  const url =
    "https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoMoedaPeriodo(moeda=@m,dataInicial=@a,dataFinalCotacao=@b)" +
    `?@m='${encodeURIComponent(currency)}'&@a='${us(from)}'&@b='${us(to)}'&$format=json&$select=cotacaoVenda,dataHoraCotacao,tipoBoletim`
  const { body } = await getJson(url, options)
  return parsePtax(body)
}
