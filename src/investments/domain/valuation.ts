import { netValue } from './average-cost'
import { BUSINESS_DAYS_PER_YEAR, type CdiEntry } from './fixed-income'
import { inflationFactor, type IpcaEntry } from './inflation'
import type { Asset, AssetClass, FixedIncomeContract, Objective, Trade } from './types'

/**
 * Patrimônio em QUALQUER dia, só a partir do livro de operações e dos dados de
 * mercado — o que substitui o snapshot gravado pelo Apps Script
 * (`docs/plano-migracao-banco.md`, "Recuperação ao abrir").
 *
 * - Listados: quantidade na data × último fechamento até a data × câmbio da data.
 *   Desdobramentos ajustam a quantidade a partir da data deles (os preços
 *   guardados são os reais do dia).
 * - Renda fixa: cada aplicação marcada na curva desde a data dela (a mesma
 *   fórmula de `markToCurve`), resgate subtrai o valor de face — como o Apps Script.
 */

export interface PricePoint {
  date: string
  close: number
}

export interface Split {
  date: string
  numerator: number
  denominator: number
}

export interface ValuationInput {
  trades: readonly Trade[]
  /** Ativos listados com a série de preços ligada (`null` = sem preço). */
  assets: readonly (Asset & { seriesKey: string | null; seriesCurrency?: string })[]
  contracts: readonly FixedIncomeContract[]
  prices: ReadonlyMap<string, readonly PricePoint[]>
  splits?: ReadonlyMap<string, readonly Split[]>
  /** Reais por unidade, por moeda. */
  fx: ReadonlyMap<string, readonly PricePoint[]>
  cdi: readonly CdiEntry[]
  ipca: readonly IpcaEntry[]
}

export interface DayValue {
  date: string
  totalBRL: number
  byClass: Partial<Record<AssetClass, number>>
  byObjective: Partial<Record<Objective, number>>
  /** Algum ativo com posição ficou sem preço recente (usou o último conhecido, ou zero). */
  estimated: boolean
  /** Usou IPCA projetado (mês ainda não divulgado). */
  provisional: boolean
}

/** Preço mais velho que isto (em dias) marca o ponto como estimado. */
export const STALE_PRICE_DAYS = 10

// ---------------------------------------------------------------------------
// Índices para não refazer produtos longos a cada dia

/** Busca binária: quantos itens têm `date <= iso` (a lista está em ordem). */
function countUpTo(list: readonly { date: string }[], iso: string): number {
  let lo = 0
  let hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (list[mid]!.date <= iso) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Último ponto com `date <= iso`, ou `null`. */
export function lastOnOrBefore<T extends { date: string }>(list: readonly T[], iso: string): T | null {
  const n = countUpTo(list, iso)
  return n > 0 ? list[n - 1]! : null
}

/**
 * Produtos acumulados do CDI por multiplicador (`% do CDI`), para que o fator
 * de `(aplicação, data]` seja uma divisão — o mesmo intervalo de `entriesInPeriod`.
 */
class CdiIndex {
  private readonly byRate = new Map<number, number[]>()
  constructor(private readonly series: readonly CdiEntry[]) {}

  private prefix(rate: number): number[] {
    let p = this.byRate.get(rate)
    if (!p) {
      p = [1]
      for (const e of this.series) p.push(p[p.length - 1]! * (1 + e.rateDaily * rate))
      this.byRate.set(rate, p)
    }
    return p
  }

  /** Dias úteis em `(from, to]`, contados pela série (como `businessDays`). */
  businessDays(from: string, to: string): number {
    return Math.max(0, countUpTo(this.series, to) - countUpTo(this.series, from))
  }

  cdiFactor(rate: number, from: string, to: string): number {
    const p = this.prefix(rate)
    const a = countUpTo(this.series, from)
    const b = countUpTo(this.series, to)
    return b > a ? p[b]! / p[a]! : 1
  }
}

const round2 = (v: number) => Math.round(v * 100) / 100

/** `markToCurve` com índice: mesmos resultados (há teste), sem varrer a série a cada dia. */
function markToCurveIndexed(index: CdiIndex, ipca: readonly IpcaEntry[], c: FixedIncomeContract, principal: number, issueDate: string, asOf: string): number {
  if (principal <= 0) return 0
  switch (c.indexer) {
    case 'cdi':
      return round2(principal * index.cdiFactor(c.rate, issueDate, asOf))
    case 'prefixed':
      return round2(principal * (1 + c.rate) ** (index.businessDays(issueDate, asOf) / BUSINESS_DAYS_PER_YEAR))
    case 'ipca': {
      const inflation = ipca.length > 0 ? inflationFactor(ipca, issueDate, asOf) : 1
      return round2(principal * inflation * (1 + c.rate) ** (index.businessDays(issueDate, asOf) / BUSINESS_DAYS_PER_YEAR))
    }
  }
}

/** Multiplicador da quantidade de uma operação de `tradeDate` vista em `asOf`: desdobramentos entre as duas. */
export function splitFactor(splits: readonly Split[] | undefined, tradeDate: string, asOf: string): number {
  if (!splits) return 1
  let f = 1
  for (const s of splits) if (s.date > tradeDate && s.date <= asOf) f *= s.numerator / s.denominator
  return f
}

/**
 * Operações com quantidade e preço ajustados pelos desdobramentos até `asOf`
 * (custo total preservado) — para o preço médio e a posição de hoje
 * (`buildPositions`) baterem com o preço real guardado.
 */
export function adjustTradesForSplits(trades: readonly Trade[], splitsBySymbol: ReadonlyMap<string, readonly Split[]>, asOf: string): Trade[] {
  return trades.map((t) => {
    if (t.kind !== 'buy' && t.kind !== 'sell') return t
    const f = splitFactor(splitsBySymbol.get(t.symbol), t.date, asOf)
    return f === 1 ? t : { ...t, quantity: t.quantity * f, unitPrice: t.unitPrice / f }
  })
}

// ---------------------------------------------------------------------------

const addDay = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

/**
 * Valor da carteira em cada dia de `from` a `to` (inclusive). Dias sem posição
 * nenhuma saem com zero. Pensado para rodar sobre anos: índices em vez de
 * varreduras por dia.
 */
export function dailyValues(input: ValuationInput, from: string, to: string): DayValue[] {
  const trades = [...input.trades].sort((a, b) => a.date.localeCompare(b.date))
  const assetBy = new Map(input.assets.map((a) => [a.symbol, a]))
  const contractBy = new Map(input.contracts.map((c) => [c.symbol, c]))
  const index = new CdiIndex(input.cdi)
  const lastIpca = input.ipca.reduce<string | null>((m, e) => (m === null || e.month > m ? e.month.slice(0, 7) : m), null)

  const out: DayValue[] = []
  for (let date = from; date <= to; date = addDay(date)) {
    const byClass: Partial<Record<AssetClass, number>> = {}
    const byObjective: Partial<Record<Objective, number>> = {}
    let estimated = false
    let provisional = false
    const add = (cls: AssetClass, objective: Objective | '', value: number) => {
      byClass[cls] = (byClass[cls] ?? 0) + value
      if (objective) byObjective[objective] = (byObjective[objective] ?? 0) + value
    }

    // Posição de cada listado e bruto de cada contrato, com as operações até a data.
    const quantity = new Map<string, number>()
    const gross = new Map<string, number>()
    for (const t of trades) {
      if (t.date > date) break
      const contract = contractBy.get(t.symbol)
      if (contract) {
        if (t.kind === 'buy') gross.set(t.symbol, (gross.get(t.symbol) ?? 0) + markToCurveIndexed(index, input.ipca, contract, netValue(t), t.date, date))
        else if (t.kind === 'sell') gross.set(t.symbol, (gross.get(t.symbol) ?? 0) - netValue(t))
        continue
      }
      if (t.kind !== 'buy' && t.kind !== 'sell') continue
      const asset = assetBy.get(t.symbol)
      const f = splitFactor(asset?.seriesKey ? input.splits?.get(asset.seriesKey) : undefined, t.date, date)
      quantity.set(t.symbol, (quantity.get(t.symbol) ?? 0) + (t.kind === 'buy' ? 1 : -1) * t.quantity * f)
    }

    for (const [symbol, value] of gross) {
      const contract = contractBy.get(symbol)!
      add('fixed_income', contract.objective, Math.max(0, round2(value)))
      if (contract.indexer === 'ipca' && lastIpca !== null && date.slice(0, 7) > lastIpca) provisional = true
    }

    for (const [symbol, qty] of quantity) {
      if (Math.abs(qty) < 1e-9) continue
      const asset = assetBy.get(symbol)
      if (!asset) continue
      const price = asset.seriesKey ? lastOnOrBefore(input.prices.get(asset.seriesKey) ?? [], date) : null
      if (!price || daysBetween(price.date, date) > STALE_PRICE_DAYS) estimated = true
      if (!price) continue
      const currency = asset.seriesCurrency ?? asset.currency
      let rate = 1
      if (currency !== 'BRL') {
        const fx = lastOnOrBefore(input.fx.get(currency) ?? [], date)
        if (!fx) {
          estimated = true
          continue
        }
        rate = fx.close
      }
      add(asset.assetClass, asset.objective, round2(qty * price.close * rate))
    }

    const totalBRL = round2(Object.values(byClass).reduce((s, v) => s + (v ?? 0), 0))
    for (const k of Object.keys(byClass) as AssetClass[]) byClass[k] = round2(byClass[k]!)
    for (const k of Object.keys(byObjective) as Objective[]) byObjective[k] = round2(byObjective[k]!)
    out.push({ date, totalBRL, byClass, byObjective, estimated, provisional })
  }
  return out
}

/** Bruto de hoje de cada contrato de renda fixa (o `marketValue` que o Apps Script gravava). */
export function fixedIncomeMarketValues(trades: readonly Trade[], contracts: readonly FixedIncomeContract[], cdi: readonly CdiEntry[], ipca: readonly IpcaEntry[], asOf: string): Map<string, number> {
  const index = new CdiIndex(cdi)
  const contractBy = new Map(contracts.map((c) => [c.symbol, c]))
  const gross = new Map<string, number>()
  for (const t of trades) {
    const c = contractBy.get(t.symbol)
    if (!c || t.date > asOf) continue
    if (t.kind === 'buy') gross.set(t.symbol, (gross.get(t.symbol) ?? 0) + markToCurveIndexed(index, ipca, c, netValue(t), t.date, asOf))
    else if (t.kind === 'sell') gross.set(t.symbol, (gross.get(t.symbol) ?? 0) - netValue(t))
  }
  return new Map([...gross].map(([k, v]) => [k, Math.max(0, round2(v))]))
}
