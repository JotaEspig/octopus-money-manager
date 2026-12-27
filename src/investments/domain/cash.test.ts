import { describe, expect, it } from 'vitest'
import { tradeCashCents } from './cash'
import type { Trade } from './types'

const base: Trade = { id: 't', date: '2026-12-10', kind: 'buy', symbol: 'X', quantity: 10, unitPrice: 12.5, currency: 'BRL', fees: 0.31, fxRate: 1, note: '', accountId: 'rico' }

describe('tradeCashCents', () => {
  it('compra tira valor + taxas do caixa', () => {
    expect(tradeCashCents(base)).toBe(-12531)
  })

  it('venda e provento põem valor − taxas', () => {
    expect(tradeCashCents({ ...base, kind: 'sell' })).toBe(12469)
    expect(tradeCashCents({ ...base, kind: 'dividend', fees: 0 })).toBe(12500)
    expect(tradeCashCents({ ...base, kind: 'interest', quantity: 1, unitPrice: 30, fees: 0 })).toBe(3000)
  })

  it('operação em dólar converte pelo câmbio dela, taxas inclusive', () => {
    // 3,85881 × 76,84 + 2,50 = 299,0109... USD × 5,88
    expect(tradeCashCents({ ...base, currency: 'USD', quantity: 3.85881, unitPrice: 76.84, fees: 2.5, fxRate: 5.88 })).toBe(-175818)
  })

  it('conta na moeda da operação recebe o valor nativo, sem câmbio', () => {
    // 296,511... + 2,50 = US$ 299,01
    expect(tradeCashCents({ ...base, currency: 'USD', quantity: 3.85881, unitPrice: 76.84, fees: 2.5, fxRate: 5.88 }, 'USD')).toBe(-29901)
  })
})
