import { AsyncLocalStorage } from 'node:async_hooks'
import type { Db } from '@/db/client'
import { readFinance, type FinanceData } from '@/db/finance'
import { localDate } from '@/lib/dates'
import type { AppData } from '@/lib/app-data'

/**
 * Escopo da requisição: o banco e QUEM está pedindo. Aberto por `withData`
 * (`src/server/request.ts`) ou pelo MCP — assim `commands.ts` não sabe de
 * cookie nem de sessão.
 *
 * Não há cache: o banco responde em milissegundos (a planilha levava segundos,
 * daí o cache de 30 s que existia aqui).
 */

export interface RequestScope {
  db: Db
  userId: string
}

const g = globalThis as typeof globalThis & { __octopusScope?: AsyncLocalStorage<RequestScope> }
const als = (g.__octopusScope ??= new AsyncLocalStorage())

export function runInScope<T>(scope: RequestScope, fn: () => Promise<T>): Promise<T> {
  return als.run(scope, fn)
}

export function getScope(): RequestScope {
  const s = als.getStore()
  if (!s) throw new Error('Acesso aos dados fora de withData(): a rota precisa abrir a sessão.')
  return s
}

/** Finanças do usuário do escopo. `fresh` existe por compatibilidade (sempre é fresco). */
export async function getData(_options: { fresh?: boolean } = {}): Promise<FinanceData> {
  const { db, userId } = getScope()
  return readFinance(db, userId, { withTrades: true })
}

/** Converte o snapshot (com `Map`/`Set`) no JSON que atravessa a rede. */
export function toAppData(data: FinanceData): AppData {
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
    fx: data.fx,
    loadedAt: new Date().toISOString(),
    today: localDate(Date.now()),
  }
}
