import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parsePtax, parseSgs } from './bcb'
import { parseBrapiQuote } from './brapi'
import { localDate } from './http'
import { parseYahooChart, unadjustFactor } from './yahoo'

/** Respostas REAIS gravadas das fontes (dez/2026 e jun/2024). */
const fixture = (name: string) => JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures', name), 'utf8')) as unknown

describe('Yahoo', () => {
  it('fechamentos da B3 no dia local, na moeda da série', () => {
    const s = parseYahooChart(fixture('yahoo-wege3.json'), 'WEGE3.SA')!
    expect(s.currency).toBe('BRL')
    expect(s.unitScale).toBe(1)
    expect(s.closes.at(-1)).toEqual({ date: '2026-12-23', close: 47.09 })
    expect(s.closes.every((c) => /^\d{4}-\d{2}-\d{2}$/.test(c.date))).toBe(true)
    expect(new Set(s.closes.map((c) => c.date)).size).toBe(s.closes.length)
  })

  it('desfaz o ajuste de desdobramento: NVDA antes do 10:1 volta a valer ~10×', () => {
    const s = parseYahooChart(fixture('yahoo-nvda-split.json'), 'NVDA')!
    expect(s.splits).toEqual([{ date: '2024-06-10', numerator: 10, denominator: 1 }])
    const before = s.closes.find((c) => c.date === '2024-06-07')!
    const after = s.closes.find((c) => c.date === '2024-06-10')!
    // Antes do desdobramento: preço real da época (~US$ 1.209), não o ajustado (~120,9).
    expect(before.close).toBeGreaterThan(1000)
    expect(after.close).toBeLessThan(200)
  })

  it('cotação em centavos de libra (GBp) vira libra', () => {
    const s = parseYahooChart(fixture('yahoo-vod-gbp.json'), 'VOD.L')!
    const raw = (fixture('yahoo-vod-gbp.json') as { chart: { result: { indicators: { quote: { close: number[] }[] } }[] } }).chart.result[0]!.indicators.quote[0]!.close
    expect(s.currency).toBe('GBP')
    expect(s.unitScale).toBe(0.01)
    expect(s.closes[0]!.close).toBeCloseTo(raw.find((c) => c !== null)! / 100, 6)
  })

  it('bolsa de outro fuso: o pregão é o dia de Tóquio', () => {
    const s = parseYahooChart(fixture('yahoo-toyota.json'), '7203.T')!
    expect(s.currency).toBe('JPY')
    expect(s.closes.at(-1)!.date).toBe('2026-12-25')
  })

  it('ticker inexistente é null, não erro', () => {
    expect(parseYahooChart(fixture('yahoo-not-found.json'), 'VUAA')).toBeNull()
    expect(parseYahooChart(null, 'X')).toBeNull()
  })

  it('fator de desajuste só conta desdobramentos POSTERIORES ao dia', () => {
    const splits = [
      { date: '2024-06-10', numerator: 10, denominator: 1 },
      { date: '2025-01-02', numerator: 1, denominator: 2 },
    ]
    expect(unadjustFactor(splits, '2024-06-07')).toBe(5)
    expect(unadjustFactor(splits, '2024-06-10')).toBe(0.5)
    expect(unadjustFactor(splits, '2025-01-02')).toBe(1)
  })
})

describe('brapi', () => {
  it('fechamento real (não o ajustado por proventos)', () => {
    const s = parseBrapiQuote(fixture('brapi-petr4.json'), 'PETR4')!
    expect(s.source).toBe('brapi')
    expect(s.currency).toBe('BRL')
    expect(s.closes.length).toBeGreaterThan(0)
    const first = (fixture('brapi-petr4.json') as { results: { historicalDataPrice: { close: number; adjustedClose: number }[] }[] }).results[0]!.historicalDataPrice[0]!
    expect(s.closes[0]!.close).toBe(first.close)
  })
})

describe('Banco Central', () => {
  it('CDI em fração ao dia', () => {
    const cdi = parseSgs(fixture('bcb-cdi.json'))
    expect(cdi.length).toBeGreaterThan(0)
    expect(cdi[0]!.date).toMatch(/^2026-12-\d{2}$/)
    expect(cdi[0]!.value).toBeCloseTo(0.00050788, 10)
  })

  it('IPCA em fração ao mês, inclusive negativo', () => {
    expect(parseSgs(fixture('bcb-ipca.json'))).toEqual([
      { date: '2026-08-01', value: -0.0032 },
      { date: '2026-09-01', value: 0.0082 },
      { date: '2026-10-01', value: 0.0014 },
      { date: '2026-11-01', value: 0.0036 },
    ])
  })

  it('SGS com erro vira lista vazia', () => {
    expect(parseSgs({ erro: 'sem dados' })).toEqual([])
  })

  it('PTAX: só o boletim de fechamento, um por dia', () => {
    const ptax = parsePtax(fixture('bcb-ptax-usd.json'))
    expect(ptax.map((p) => p.date)).toEqual([...new Set(ptax.map((p) => p.date))])
    expect(ptax.length).toBeGreaterThan(0)
    expect(ptax.every((p) => p.value > 4 && p.value < 8)).toBe(true)
  })
})

describe('data local', () => {
  it('o mesmo instante cai em dias diferentes conforme a bolsa', () => {
    const ts = Date.parse('2026-12-24T23:30:00Z') / 1000
    expect(localDate(ts, 'America/Sao_Paulo')).toBe('2026-12-24')
    expect(localDate(ts, 'Asia/Tokyo')).toBe('2026-12-25')
  })
})
