import { describe, expect, it } from 'vitest'
import { markToCurve, type CdiEntry } from './fixed-income'
import type { IpcaEntry } from './inflation'
import type { Asset, FixedIncomeContract, Trade } from './types'
import { adjustTradesForSplits, dailyValues, fixedIncomeMarketValues, lastOnOrBefore, splitFactor, type ValuationInput } from './valuation'

const trade = (o: Partial<Trade>): Trade => ({ id: Math.random().toString(36), date: '2026-01-05', kind: 'buy', symbol: 'X', quantity: 1, unitPrice: 1, currency: 'BRL', fees: 0, fxRate: 1, note: '', accountId: null, ...o })

/** Dias úteis (seg–sex) de jan a jun/2026 com CDI variando. */
const cdi: CdiEntry[] = (() => {
  const out: CdiEntry[] = []
  for (let d = new Date('2026-01-02T00:00:00Z'); d <= new Date('2026-06-30T00:00:00Z'); d = new Date(d.getTime() + 86_400_000)) {
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue
    out.push({ date: d.toISOString().slice(0, 10), rateDaily: 0.0004 + (d.getUTCDate() % 7) * 0.00001 })
  }
  return out
})()
const ipca: IpcaEntry[] = [
  { month: '2025-12', rateMonthly: 0.004 },
  { month: '2026-01', rateMonthly: 0.005 },
  { month: '2026-02', rateMonthly: -0.001 },
  { month: '2026-03', rateMonthly: 0.003 },
]

const contract = (symbol: string, indexer: FixedIncomeContract['indexer'], rate: number): FixedIncomeContract => ({
  symbol, name: symbol, issuer: '', indexer, rate, issueDate: '2026-01-05', maturity: '2030-01-01', dailyLiquidity: false, fgc: false, marketValue: 0, objective: 'liquidity',
})

const contracts = [contract('RF-CDI', 'cdi', 1.1), contract('RF-PRE', 'prefixed', 0.14), contract('RF-IPCA', 'ipca', 0.07)]

describe('renda fixa: igual ao markToCurve em todos os dias', () => {
  it.each(contracts.map((c) => [c.indexer, c] as const))('%s', (_, c) => {
    const trades = [trade({ symbol: c.symbol, date: '2026-01-05', quantity: 10_000 }), trade({ symbol: c.symbol, date: '2026-02-10', quantity: 3_000 })]
    const input: ValuationInput = { trades, assets: [], contracts: [c], prices: new Map(), fx: new Map(), cdi, ipca }
    for (const day of dailyValues(input, '2026-01-01', '2026-06-30')) {
      const expected = trades
        .filter((t) => t.date <= day.date)
        .reduce((s, t) => s + markToCurve({ principal: t.quantity, indexer: c.indexer, rate: c.rate, issueDate: t.date, asOf: day.date, series: cdi, ipca }), 0)
      expect(day.totalBRL, day.date).toBeCloseTo(expected, 2)
    }
  })

  it('resgate subtrai o valor de face e o bruto nunca fica negativo', () => {
    const c = contracts[0]!
    const trades = [trade({ symbol: c.symbol, quantity: 1000 }), trade({ symbol: c.symbol, kind: 'sell', date: '2026-03-02', quantity: 5000 })]
    const values = fixedIncomeMarketValues(trades, [c], cdi, ipca, '2026-03-10')
    expect(values.get(c.symbol)).toBe(0)
  })

  it('o bruto de hoje é a soma das aplicações marcadas na curva', () => {
    const c = contracts[1]!
    const trades = [trade({ symbol: c.symbol, quantity: 1000 }), trade({ symbol: c.symbol, date: '2026-03-02', quantity: 500 })]
    const expected = markToCurve({ principal: 1000, indexer: 'prefixed', rate: 0.14, issueDate: '2026-01-05', asOf: '2026-06-30', series: cdi })
      + markToCurve({ principal: 500, indexer: 'prefixed', rate: 0.14, issueDate: '2026-03-02', asOf: '2026-06-30', series: cdi })
    expect(fixedIncomeMarketValues(trades, [c], cdi, ipca, '2026-06-30').get(c.symbol)).toBeCloseTo(expected, 2)
  })

  it('IPCA além do último mês divulgado marca o ponto como provisório', () => {
    const c = contracts[2]!
    const input: ValuationInput = { trades: [trade({ symbol: c.symbol, quantity: 1000 })], assets: [], contracts: [c], prices: new Map(), fx: new Map(), cdi, ipca }
    const [march] = dailyValues(input, '2026-03-20', '2026-03-20')
    const [april] = dailyValues(input, '2026-04-20', '2026-04-20')
    expect(march!.provisional).toBe(false)
    expect(april!.provisional).toBe(true)
  })
})

describe('listados', () => {
  const asset = (symbol: string, o: Partial<Asset & { seriesKey: string }> = {}): Asset & { seriesKey: string } => ({
    symbol, name: symbol, assetClass: 'br_stock', currency: 'BRL', objective: 'growth', exchange: 'b3', seriesKey: `${symbol}@b3`, ...o,
  })

  it('quantidade na data × último fechamento × câmbio, por classe e objetivo', () => {
    const input: ValuationInput = {
      trades: [trade({ symbol: 'WEGE3', quantity: 10 }), trade({ symbol: 'VOO', quantity: 2, date: '2026-01-06', currency: 'USD' }), trade({ symbol: 'WEGE3', kind: 'sell', quantity: 4, date: '2026-01-08' })],
      assets: [asset('WEGE3'), asset('VOO', { assetClass: 'intl_stock', currency: 'USD', exchange: 'us', seriesKey: 'VOO@us', objective: '' })],
      contracts: [],
      prices: new Map([
        ['WEGE3@b3', [{ date: '2026-01-05', close: 40 }, { date: '2026-01-07', close: 42 }]],
        ['VOO@us', [{ date: '2026-01-06', close: 500 }]],
      ]),
      fx: new Map([['USD', [{ date: '2026-01-06', close: 5.5 }]]]),
      cdi: [],
      ipca: [],
    }
    const days = dailyValues(input, '2026-01-04', '2026-01-09')
    expect(days.map((d) => d.totalBRL)).toEqual([0, 400, 400 + 5500, 420 + 5500, 252 + 5500, 252 + 5500])
    expect(days.at(-1)!.byClass).toEqual({ br_stock: 252, intl_stock: 5500 })
    // VOO sem objetivo não entra na divisão por objetivo.
    expect(days.at(-1)!.byObjective).toEqual({ growth: 252 })
  })

  it('desdobramento multiplica a quantidade a partir da data dele', () => {
    const input: ValuationInput = {
      trades: [trade({ symbol: 'NVDA', quantity: 3, date: '2024-06-05', currency: 'USD' })],
      assets: [asset('NVDA', { currency: 'USD', exchange: 'us', seriesKey: 'NVDA@us', assetClass: 'intl_stock' })],
      contracts: [],
      prices: new Map([['NVDA@us', [{ date: '2024-06-07', close: 1209 }, { date: '2024-06-10', close: 121.8 }]]]),
      splits: new Map([['NVDA@us', [{ date: '2024-06-10', numerator: 10, denominator: 1 }]]]),
      fx: new Map([['USD', [{ date: '2024-06-01', close: 5 }]]]),
      cdi: [],
      ipca: [],
    }
    const [fri, , , mon] = dailyValues(input, '2024-06-07', '2024-06-10')
    expect(fri!.totalBRL).toBe(3 * 1209 * 5)
    expect(mon!.totalBRL).toBe(30 * 121.8 * 5)
  })

  it('sem preço, ou preço velho demais, marca como estimado', () => {
    const input: ValuationInput = {
      trades: [trade({ symbol: 'A', quantity: 1 })],
      assets: [asset('A')],
      contracts: [],
      prices: new Map([['A@b3', [{ date: '2026-01-05', close: 10 }]]]),
      fx: new Map(),
      cdi: [],
      ipca: [],
    }
    const [fresh] = dailyValues(input, '2026-01-06', '2026-01-06')
    const [stale] = dailyValues(input, '2026-02-01', '2026-02-01')
    expect(fresh!.estimated).toBe(false)
    expect(stale!.estimated).toBe(true)
    expect(stale!.totalBRL).toBe(10)
  })
})

describe('auxiliares', () => {
  it('lastOnOrBefore e splitFactor', () => {
    const list = [{ date: '2026-01-02' }, { date: '2026-01-05' }]
    expect(lastOnOrBefore(list, '2026-01-01')).toBeNull()
    expect(lastOnOrBefore(list, '2026-01-04')).toEqual({ date: '2026-01-02' })
    expect(splitFactor([{ date: '2026-02-01', numerator: 2, denominator: 1 }], '2026-01-01', '2026-02-01')).toBe(2)
    expect(splitFactor([{ date: '2026-02-01', numerator: 2, denominator: 1 }], '2026-02-01', '2026-03-01')).toBe(1)
  })

  it('ajuste das operações preserva o custo total', () => {
    const [t] = adjustTradesForSplits([trade({ symbol: 'N', quantity: 3, unitPrice: 1200, date: '2024-06-05' })], new Map([['N', [{ date: '2024-06-10', numerator: 10, denominator: 1 }]]]), '2024-07-01')
    expect(t!.quantity).toBe(30)
    expect(t!.quantity * t!.unitPrice).toBeCloseTo(3600, 9)
  })
})
