/**
 * HTTP das fontes de mercado: tempo-limite, novas tentativas em falha
 * passageira (rede, 429, 5xx) e `fetch` substituível — os testes passam um
 * falso que devolve as respostas gravadas em `fixtures/`, sem rede.
 */

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

export interface HttpOptions {
  fetch?: FetchLike
  headers?: Record<string, string>
  attempts?: number
  timeoutMs?: number
  /** Espera entre tentativas (ms); os testes passam 0. */
  backoffMs?: number
}

/** Identificação genérica: nenhuma fonte recebe dado do usuário além de ticker e datas. */
export const USER_AGENT = 'Mozilla/5.0 (compatible; octopus-app)'

export class MarketFetchError extends Error {
  override name = 'MarketFetchError'
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message)
  }
}

/** JSON da URL. 404 devolve `{ status: 404 }` sem lançar (ativo que não existe é resposta, não falha). */
export async function getJson(url: string, options: HttpOptions = {}): Promise<{ status: number; body: unknown }> {
  const { fetch = globalThis.fetch, headers = {}, attempts = 3, timeoutMs = 15_000, backoffMs = 500 } = options
  let last: unknown
  for (let i = 0; i < attempts; i++) {
    if (i > 0 && backoffMs > 0) await new Promise((r) => setTimeout(r, backoffMs * 2 ** (i - 1)))
    try {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(timeoutMs) })
      if (res.status === 429 || res.status >= 500) {
        last = new MarketFetchError(`${new URL(url).host} respondeu ${res.status}`, res.status)
        continue
      }
      const body = (await res.json().catch(() => null)) as unknown
      return { status: res.status, body }
    } catch (error) {
      last = error
    }
  }
  throw last instanceof MarketFetchError ? last : new MarketFetchError(`Falha ao buscar ${new URL(url).host}: ${last instanceof Error ? last.message : String(last)}`, null)
}

/** `AAAA-MM-DD` do instante no fuso da bolsa (um pregão de Tóquio é do dia de Tóquio). */
export function localDate(epochSeconds: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(epochSeconds * 1000))
}
