import type { Asset, Exchange } from '@/investments/domain/types'

/**
 * Qual ticker procurar em cada fonte. A bolsa do cadastro vem primeiro; se a
 * fonte não achar, tenta as outras bolsas da MESMA moeda — o GOOGLEFINANCE
 * achava o VUAA cadastrado como EUA, o Yahoo só acha `VUAA.L` (Londres).
 */

/** Bolsa do ativo; cadastro anterior à coluna "Bolsa" cai para a moeda (como o Apps Script). */
export function venueOf(asset: Pick<Asset, 'exchange' | 'currency'>): Exchange {
  return asset.exchange || (asset.currency === 'BRL' ? 'b3' : 'us')
}

export function seriesKey(symbol: string, venue: Exchange): string {
  return `${symbol}@${venue}`
}

const YAHOO_SUFFIX: Record<Exchange, string> = { b3: '.SA', lse: '.L', us: '' }

/** Bolsas a tentar, na ordem: a do cadastro e depois as da mesma moeda. */
export function venueCandidates(asset: Pick<Asset, 'exchange' | 'currency'>): Exchange[] {
  const first = venueOf(asset)
  const sameCurrency: Exchange[] = asset.currency === 'BRL' ? ['b3'] : ['us', 'lse']
  return [first, ...sameCurrency.filter((v) => v !== first)]
}

export function yahooSymbol(symbol: string, venue: Exchange): string {
  return `${symbol}${YAHOO_SUFFIX[venue]}`
}
