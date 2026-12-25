import { AsyncLocalStorage } from 'node:async_hooks'
import { localDate } from '@/lib/dates'
import type { AppData } from '@/lib/app-data'
import type { SheetsContext } from '@/sheets/client'
import { readAll, type SheetData } from '@/sheets/repositories'

/**
 * Cache em memória do snapshot da planilha, POR planilha e por usuário.
 *
 * Ler as quatro abas leva alguns segundos; a tela não pode esperar isso a cada
 * clique. Leituras comuns usam o cache (TTL curto); ESCRITAS sempre partem de uma
 * leitura nova (para validar contra o que existe agora) e depois ATUALIZAM o cache
 * com o que gravaram, em vez de reler tudo.
 *
 * O contexto da requisição (credencial + planilha de quem chamou) chega por
 * `AsyncLocalStorage`, aberto por `withSheets` (`src/server/request.ts`) — assim
 * `commands.ts` continua sem saber de cookie nem de sessão.
 *
 * Vive em `globalThis` para sobreviver ao hot-reload do `next dev`.
 */

const TTL_MS = 30_000

interface Cached {
  data: SheetData
  loadedAt: number
}

interface Slot {
  cached?: Cached
  inflight?: Promise<Cached>
}

export interface RequestScope {
  ctx: SheetsContext
  /** Chave do cache: usuário + planilha (o mesmo servidor pode atender várias pessoas). */
  cacheKey: string
}

const g = globalThis as typeof globalThis & {
  __moneyStoreV2?: { slots: Map<string, Slot>; als: AsyncLocalStorage<RequestScope> }
}
const store = (g.__moneyStoreV2 ??= { slots: new Map(), als: new AsyncLocalStorage() })

export function runInScope<T>(scope: RequestScope, fn: () => Promise<T>): Promise<T> {
  return store.als.run(scope, fn)
}

function scope(): RequestScope {
  const s = store.als.getStore()
  if (!s) throw new Error('Acesso à planilha fora de withSheets(): a rota precisa abrir a sessão.')
  return s
}

function slot(): Slot {
  const key = scope().cacheKey
  let s = store.slots.get(key)
  if (!s) store.slots.set(key, (s = {}))
  return s
}

export function getContext(): SheetsContext {
  return scope().ctx
}

/** `fresh` ignora o cache (escrita, ou o botão de atualizar). Leituras simultâneas dividem a mesma chamada. */
export async function getData(options: { fresh?: boolean } = {}): Promise<SheetData> {
  const s = slot()
  const hit = s.cached
  if (!options.fresh && hit && Date.now() - hit.loadedAt < TTL_MS) return hit.data
  s.inflight ??= readAll(getContext())
    .then((data) => (s.cached = { data, loadedAt: Date.now() }))
    .finally(() => {
      s.inflight = undefined
    })
  return (await s.inflight).data
}

/** Atualiza o cache com o que acabou de ser gravado (sem reler a planilha). */
export function patchCache(update: (data: SheetData) => SheetData): void {
  const s = slot()
  if (!s.cached) return
  s.cached = { data: update(s.cached.data), loadedAt: s.cached.loadedAt }
}

/** Esquece o cache da planilha atual (troca de planilha, reinstalação). */
export function dropCache(): void {
  store.slots.delete(scope().cacheKey)
}

export function loadedAt(): number {
  return slot().cached?.loadedAt ?? Date.now()
}

/** Converte o snapshot (com `Map`/`Set`) no JSON que atravessa a rede. */
export function toAppData(data: SheetData): AppData {
  const { spreadsheetId } = getContext()
  return {
    accounts: data.accounts,
    categories: data.categories,
    transactions: data.transactions,
    recurrences: data.recurrences,
    archivedAccountIds: [...data.archivedAccountIds],
    archivedCategoryIds: [...data.archivedCategoryIds],
    inactiveRecurrenceIds: [...data.inactiveRecurrenceIds],
    stamps: Object.fromEntries(data.stamps),
    issues: data.issues,
    loadedAt: new Date(loadedAt()).toISOString(),
    today: localDate(Date.now()),
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}`,
  }
}
