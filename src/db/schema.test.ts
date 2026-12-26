import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as schema from './schema'

/**
 * Defesa equivalente à das planilhas: mudar `schema.ts` sem gerar a migração
 * (`npm run db:generate`) faria o banco de quem já usa o app ficar para trás
 * em silêncio. Este teste compara o schema com o último snapshot de `drizzle/`.
 */
describe('schema do banco', () => {
  it('não há mudança no schema sem migração gerada', async () => {
    const { generateSQLiteDrizzleJson, generateSQLiteMigration } = await import('drizzle-kit/api')
    const meta = resolve(import.meta.dirname, '../../drizzle/meta')
    const last = readdirSync(meta)
      .filter((f) => f.endsWith('_snapshot.json'))
      .sort()
      .at(-1)
    expect(last, 'nenhum snapshot em drizzle/meta').toBeDefined()
    const previous = JSON.parse(readFileSync(resolve(meta, last!), 'utf8'))
    const current = await generateSQLiteDrizzleJson(schema)
    const statements = await generateSQLiteMigration(previous, current)
    expect(statements, 'rode `npm run db:generate` e versione a migração').toEqual([])
  })
})
