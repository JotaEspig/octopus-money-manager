import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { MarketDeps } from './sync'

/**
 * Mercado falso para testes: responde com as gravações reais de `fixtures/` e
 * anota cada URL pedida. Nada aqui é usado fora de teste.
 */

const fixture = (name: string) => readFileSync(resolve(import.meta.dirname, 'fixtures', name), 'utf8')

/** Fonte falsa: responde com as gravações reais e anota cada URL pedida. */
export function fakeMarket(overrides: { yahoo?: Record<string, string | number> } = {}) {
  const calls: string[] = []
  const yahoo: Record<string, string | number> = {
    'WEGE3.SA': 'yahoo-wege3.json',
    'VUAA.L': 'yahoo-vuaa-l.json',
    NVDA: 'yahoo-nvda-split.json',
    'HKDBRL=X': 'yahoo-hkdbrl.json',
    ...overrides.yahoo,
  }
  const fetch = async (url: string) => {
    calls.push(url)
    const json = (body: string, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'application/json' } })
    const u = new URL(url)
    if (u.host === 'query1.finance.yahoo.com') {
      const symbol = decodeURIComponent(u.pathname.split('/').pop()!)
      const hit = yahoo[symbol]
      if (typeof hit === 'number') return json('{}', hit)
      return hit ? json(fixture(hit)) : json(fixture('yahoo-not-found.json'), 404)
    }
    if (u.host === 'brapi.dev') return json(fixture('brapi-petr4.json').replaceAll('PETR4', 'WEGE3'))
    if (url.includes('sgs.12/')) return json(fixture('bcb-cdi.json'))
    if (url.includes('sgs.433/')) return json(fixture('bcb-ipca.json'))
    if (u.host === 'olinda.bcb.gov.br') return json(url.includes("'USD'") ? fixture('bcb-ptax-usd.json') : '{"value":[]}')
    throw new Error(`URL inesperada no teste: ${url}`)
  }
  return { calls, deps: { fetch, now: new Date('2026-12-24T22:00:00Z'), backoffMs: 0 } satisfies MarketDeps }
}

