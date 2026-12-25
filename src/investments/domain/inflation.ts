/**
 * Correção monetária de papéis IPCA+ — o fator que multiplica o cupom real.
 *
 * Convenção do Tesouro Direto: o VNA (valor nominal atualizado) é corrigido
 * pelo IPCA de um mês, mas só passa a refleti-lo por inteiro no dia 15 do mês
 * seguinte. Entre dois dias 15, a variação acumula pro-rata por dias úteis:
 *
 *     VNA(d) = Π IPCA_k (k < m) × (1 + IPCA_m) ^ (du(âncora_m, d) / du(âncora_m, âncora_m+1))
 *
 * onde `âncora_m` é o dia 15 do mês `m` e `d` está entre `âncora_m` e a próxima.
 * O fator de uma aplicação é `VNA(hoje) / VNA(data da aplicação)`.
 *
 * ⚠️ Duas aproximações, ambas declaradas:
 *
 * 1. **Dias úteis = dias de semana.** Não há tabela de feriados aqui. O erro
 *    fica na casa de centésimos de ponto percentual por mês.
 * 2. **Mês ainda não divulgado.** O IPCA do mês corrente sai por volta do dia
 *    10 do mês seguinte; até lá a ANBIMA usa uma projeção própria, que não é
 *    API aberta. Usamos o último IPCA realizado (ou `projection`, se informada).
 *
 * Para acompanhar a carteira serve; para conferir o extrato da corretora ao
 * centavo, não.
 */

/** IPCA de um mês de referência. `rateMonthly` é FRAÇÃO (0,0052), não percentual. */
export interface IpcaEntry {
  /** Mês de referência: `yyyy-mm` ou `yyyy-mm-dd` (só ano e mês importam). */
  month: string
  rateMonthly: number
}

export interface InflationOptions {
  /** IPCA mensal presumido para meses sem dado. Padrão: o último realizado. */
  projection?: number
}

/** Dia do mês em que o VNA incorpora o IPCA do mês anterior. */
const ANCHOR_DAY = 15

/** Índice inteiro de um mês: `ano × 12 + (mês − 1)`. Facilita somar meses. */
function monthIndex(year: number, month: number): number {
  return year * 12 + (month - 1)
}

function parseMonth(value: string): number {
  const year = Number(value.slice(0, 4))
  const month = Number(value.slice(5, 7))
  return monthIndex(year, month)
}

function anchorMs(index: number): number {
  return Date.UTC(Math.floor(index / 12), index % 12, ANCHOR_DAY)
}

function isoToMs(iso: string): number {
  return Date.parse(`${iso.slice(0, 10)}T00:00:00Z`)
}

const DAY_MS = 86_400_000

/** Dias de semana no intervalo `(from, to]`, em milissegundos UTC. */
export function weekdaysBetween(fromMs: number, toMs: number): number {
  let count = 0
  for (let cursor = fromMs + DAY_MS; cursor <= toMs; cursor += DAY_MS) {
    const weekday = new Date(cursor).getUTCDay()
    if (weekday !== 0 && weekday !== 6) count += 1
  }
  return count
}

/**
 * Fator acumulado do IPCA entre duas datas ISO (1,05 = 5% de inflação).
 *
 * Devolve 1 quando não há série, quando `to <= from`, ou para o trecho anterior
 * ao primeiro mês da série — "sem dado" não é "inflação zero medida", mas é o
 * único valor que não inventa correção. Mantenha a aba `IPCA` cobrindo a data
 * da aplicação mais antiga.
 */
export function inflationFactor(
  series: readonly IpcaEntry[],
  from: string,
  to: string,
  options: InflationOptions = {},
): number {
  if (series.length === 0 || to <= from) return 1

  const rates = new Map<number, number>()
  for (const entry of series) rates.set(parseMonth(entry.month), entry.rateMonthly)

  const indexes = [...rates.keys()]
  const first = Math.min(...indexes)
  const last = Math.max(...indexes)
  const projection = options.projection ?? rates.get(last)!

  const rateOf = (index: number): number => {
    const known = rates.get(index)
    if (known !== undefined) return known
    return index > last ? projection : 0
  }

  /** Índice acumulado do VNA na data, relativo ao início da série. */
  const vna = (iso: string): number => {
    const ms = isoToMs(iso)
    const date = new Date(ms)
    let anchor = monthIndex(date.getUTCFullYear(), date.getUTCMonth() + 1)
    if (date.getUTCDate() < ANCHOR_DAY) anchor -= 1

    let accumulated = 1
    for (let k = first; k < anchor; k += 1) accumulated *= 1 + rateOf(k)

    const start = anchorMs(anchor)
    const span = weekdaysBetween(start, anchorMs(anchor + 1))
    const elapsed = weekdaysBetween(start, ms)
    return accumulated * (1 + rateOf(anchor)) ** (elapsed / span)
  }

  return vna(to) / vna(from)
}
