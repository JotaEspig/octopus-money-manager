import { defineConfig } from 'drizzle-kit'

/** Gera as migrações do banco a partir de `src/db/schema.ts`: `npm run db:generate`. */
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.ts',
  out: './drizzle',
})
