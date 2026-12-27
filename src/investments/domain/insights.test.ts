import { describe, expect, it } from 'vitest'
import { currencyExposure, incomeBetween, monthRange, monthlyFlows, topConcentration } from './insights'
import type { Position, Trade } from './types'

function trade(overrides: Partial<Trade>): Trade {
  return { id: 'x', date: '2026-01-10', kind: 'buy', symbol: 'AAPL', quantity: 1, unitPrice: 100, currency: 'BRL', fees: 0, fxRate: 1, note: '', accountId: null, ...overrides }
}

function position(symbol: string, currency: Position['currency'], marketValueBRL: number): Position {
  return { symbol, currency, marketValueBRL } as Position
}

describe('monthRange', () => {
  it('atravessa a virada do ano', () => {
    expect(monthRange('2026-02', 4)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02'])
  })
})

describe('monthlyFlows', () => {
  it('separa compra, venda e provento por mês, em reais ao câmbio da operação', () => {
    const flows = monthlyFlows(
      [
        trade({ date: '2026-01-10', quantity: 2, unitPrice: 100, fees: 1 }),
        trade({ date: '2026-01-20', currency: 'USD', unitPrice: 10, fxRate: 5 }),
        trade({ date: '2026-02-03', kind: 'sell', unitPrice: 300, fees: 2 }),
        trade({ date: '2026-02-15', kind: 'dividend', unitPrice: 7.5 }),
        trade({ date: '2025-06-01', unitPrice: 999 }), // fora da janela
      ],
      '2026-03',
      3,
    )
    expect(flows).toEqual([
      { month: '2026-01', boughtBRL: 251, soldBRL: 0, incomeBRL: 0 },
      { month: '2026-02', boughtBRL: 0, soldBRL: 298, incomeBRL: 7.5 },
      { month: '2026-03', boughtBRL: 0, soldBRL: 0, incomeBRL: 0 },
    ])
  })
})

describe('incomeBetween', () => {
  it('soma só dividendos e juros no intervalo (from, to]', () => {
    const trades = [
      trade({ kind: 'dividend', date: '2025-12-31', unitPrice: 5 }),
      trade({ kind: 'interest', date: '2026-01-01', unitPrice: 3, currency: 'USD', fxRate: 5 }),
      trade({ kind: 'buy', date: '2026-01-02', unitPrice: 100 }),
    ]
    expect(incomeBetween(trades, '2025-12-31', '2026-12-31')).toBe(15)
    expect(incomeBetween(trades, null, '2026-12-31')).toBe(20)
  })
})

describe('exposição e concentração', () => {
  const positions = [position('A', 'BRL', 600), position('B', 'USD', 300), position('C', 'BRL', 100), position('D', 'BRL', 0)]

  it('exposição por moeda, maior primeiro', () => {
    expect(currencyExposure(positions)).toEqual([
      { currency: 'BRL', valueBRL: 700, share: 0.7 },
      { currency: 'USD', valueBRL: 300, share: 0.3 },
    ])
  })

  it('concentração nas maiores posições', () => {
    expect(topConcentration(positions, 1)).toBeCloseTo(0.6)
    expect(topConcentration(positions, 5)).toBe(1)
    expect(topConcentration([], 5)).toBe(0)
  })
})
