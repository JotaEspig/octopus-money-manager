import { localDate } from '@/lib/dates'
import type { AppData } from '@/lib/app-data'
import { loadEnv } from '@/lib/env'
import { createContext, type SheetsContext } from '@/sheets/client'
import { readAll, type SheetData } from '@/sheets/repositories'

/**
 * Cache em memória do snapshot da planilha.
 *
 * Ler as quatro abas leva alguns segundos; a tela não pode esperar isso a cada
 * clique. Leituras comuns usam o cache (TTL curto); ESCRITAS sempre partem de uma
 * leitura nova (para validar contra o que existe agora) e depois ATUALIZAM o cache
 * com o que gravaram, em vez de reler tudo.
 *
 * Vive em `globalThis` para sobreviver ao hot-reload do `next dev`.
 */

const TTL_MS = 30_000

interface Cached {
  data: SheetData
  loadedAt: number
}

const g = globalThis as typeof globalThis & {
  __moneyStore?: { cached?: Cached; inflight?: Promise<Cached>; ctx?: SheetsContext }
}
const store = (g.__moneyStore ??= {})

export function getContext(): SheetsContext {
  return (store.ctx ??= createContext())
}

async function load(): Promise<Cached> {
  const cached: Cached = { data: await readAll(getContext()), loadedAt: Date.now() }
  store.cached = cached
  return cached
}

/** `fresh` ignora o cache (escrita, ou o botão de atualizar). Leituras simultâneas dividem a mesma chamada. */
export async function getData(options: { fresh?: boolean } = {}): Promise<SheetData> {
  const hit = store.cached
  if (!options.fresh && hit && Date.now() - hit.loadedAt < TTL_MS) return hit.data
  store.inflight ??= load().finally(() => {
    store.inflight = undefined
  })
  return (await store.inflight).data
}

/** Atualiza o cache com o que acabou de ser gravado (sem reler a planilha). */
export function patchCache(update: (data: SheetData) => SheetData): void {
  if (!store.cached) return
  store.cached = { data: update(store.cached.data), loadedAt: store.cached.loadedAt }
}

export function loadedAt(): number {
  return store.cached?.loadedAt ?? Date.now()
}

/** Converte o snapshot (com `Map`/`Set`) no JSON que atravessa a rede. */
export function toAppData(data: SheetData): AppData {
  const { spreadsheetId } = loadEnv()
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
