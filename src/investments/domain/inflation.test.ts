import { describe, expect, it } from 'vitest'
import { inflationFactor, weekdaysBetween, type IpcaEntry } from './inflation'

const JUN = { month: '2026-06-01', rateMonthly: 0.004 }
const JUL = { month: '2026-07-01', rateMonthly: 0.005 }
const AUG = { month: '2026-08-01', rateMonthly: 0.003 }

describe('inflationFactor', () => {
  it('sem série ou sem intervalo, não corrige', () => {
    expect(inflationFactor([], '2026-01-01', '2026-12-31')).toBe(1)
    expect(inflationFactor([JUN], '2026-07-15', '2026-07-15')).toBe(1)
    expect(inflationFactor([JUN], '2026-08-15', '2026-07-15')).toBe(1)
  })

  it('de um dia 15 ao seguinte, vale o IPCA do primeiro mês por inteiro', () => {
    // O VNA de 15/ago incorpora o IPCA de julho.
    expect(inflationFactor([JUN, JUL], '2026-07-15', '2026-08-15')).toBeCloseTo(1.005, 10)
  })

  it('compõe meses consecutivos', () => {
    expect(inflationFactor([JUN, JUL, AUG], '2026-06-15', '2026-08-15')).toBeCloseTo(1.004 * 1.005, 10)
  })

  it('entre dois dias 15 acumula pro-rata por dias úteis', () => {
    const factor = inflationFactor([JUN, JUL], '2026-07-15', '2026-08-01')
    const elapsed = weekdaysBetween(Date.UTC(2026, 6, 15), Date.UTC(2026, 7, 1))
    const span = weekdaysBetween(Date.UTC(2026, 6, 15), Date.UTC(2026, 7, 15))
    expect(factor).toBeCloseTo(1.005 ** (elapsed / span), 10)
    expect(factor).toBeGreaterThan(1)
    expect(factor).toBeLessThan(1.005)
  })

  it('antes do dia 15 ainda pertence à janela do mês anterior', () => {
    // 10/ago está entre as âncoras de 15/jul e 15/ago: rende a fração do IPCA de julho.
    const factor = inflationFactor([JUN, JUL], '2026-07-15', '2026-08-10')
    expect(factor).toBeGreaterThan(1.004)
    expect(factor).toBeLessThan(1.005)
  })

  it('mês não divulgado usa o último IPCA realizado', () => {
    // Série só até junho: o IPCA de julho (que entra em 15/ago) é projetado.
    expect(inflationFactor([JUN], '2026-07-15', '2026-08-15')).toBeCloseTo(1.004, 10)
  })

  it('a projeção informada substitui o último realizado', () => {
    expect(inflationFactor([JUN], '2026-07-15', '2026-08-15', { projection: 0.01 })).toBeCloseTo(1.01, 10)
  })

  it('trecho anterior ao início da série não inventa correção', () => {
    expect(inflationFactor([JUL], '2026-01-15', '2026-07-15')).toBe(1)
  })

  it('não depende da ordem da série', () => {
    const shuffled: IpcaEntry[] = [JUL, AUG, JUN]
    expect(inflationFactor(shuffled, '2026-06-15', '2026-09-15')).toBeCloseTo(
      inflationFactor([JUN, JUL, AUG], '2026-06-15', '2026-09-15'),
      12,
    )
  })
})

describe('weekdaysBetween', () => {
  it('conta só dias de semana em (from, to]', () => {
    // 2026-07-15 é quarta; até 2026-07-20 (segunda): qui, sex, seg = 3
    expect(weekdaysBetween(Date.UTC(2026, 6, 15), Date.UTC(2026, 6, 20))).toBe(3)
  })
})
