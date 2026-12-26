import { openDb, type OpenDb } from './client'

/**
 * A conexão do processo (app ou MCP): uma só, aberta na primeira vez e
 * reaproveitada. Vive em `globalThis` para sobreviver ao hot-reload do `next dev`.
 */
const g = globalThis as typeof globalThis & { __octopusDb?: Promise<OpenDb> }

export function getDb(): Promise<OpenDb['db']> {
  g.__octopusDb ??= openDb().catch((error: unknown) => {
    g.__octopusDb = undefined
    throw error
  })
  return g.__octopusDb.then((o) => o.db)
}
