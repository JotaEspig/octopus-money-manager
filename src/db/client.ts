import { mkdirSync } from 'node:fs'
import { dirname, isAbsolute, resolve } from 'node:path'
import { createClient, type Client } from '@libsql/client'
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql'
import { migrate } from 'drizzle-orm/libsql/migrator'
import * as schema from './schema'

/**
 * Conexão com o banco. Local é um arquivo SQLite (`data/octopus.db`, fora do
 * git); o mesmo código fala com Turso se `OCTOPUS_DB_URL` apontar para lá.
 *
 * Abrir aplica as migrações pendentes de `drizzle/` — não há passo manual, e
 * um banco antigo nunca roda com código novo sem migrar.
 */

export type Db = LibSQLDatabase<typeof schema>

export interface OpenDb {
  db: Db
  client: Client
}

export const DEFAULT_DB_FILE = 'data/octopus.db'

export function defaultDbUrl(root = process.cwd()): string {
  const fromEnv = process.env.OCTOPUS_DB_URL?.trim()
  if (fromEnv) return fromEnv
  const file = resolve(/* turbopackIgnore: true */ root, DEFAULT_DB_FILE)
  return `file:${file}`
}

export async function openDb(url = defaultDbUrl(), options: { migrationsFolder?: string; authToken?: string } = {}): Promise<OpenDb> {
  if (url.startsWith('file:')) {
    const path = url.slice('file:'.length)
    if (isAbsolute(path)) mkdirSync(dirname(path), { recursive: true })
  }
  const authToken = options.authToken ?? process.env.OCTOPUS_DB_AUTH_TOKEN?.trim()
  const client = createClient({ url, ...(authToken ? { authToken } : {}) })
  // SQLite deixa as chaves estrangeiras DESLIGADAS por padrão, por conexão.
  await client.execute('PRAGMA foreign_keys = ON')
  if (url.startsWith('file:')) {
    await client.execute('PRAGMA journal_mode = WAL')
    // App e MCPs são processos diferentes no mesmo arquivo: espera a vez em vez de falhar.
    await client.execute('PRAGMA busy_timeout = 5000')
  }
  const db = drizzle(client, { schema })
  await migrate(db, { migrationsFolder: options.migrationsFolder ?? resolve(/* turbopackIgnore: true */ process.cwd(), 'drizzle') })
  return { db, client }
}

/** Banco em memória, já migrado — para testes. */
export function openTestDb(): Promise<OpenDb> {
  return openDb(':memory:', { migrationsFolder: resolve(import.meta.dirname, '../../drizzle') })
}
