import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // O vitest não lê os `paths` do tsconfig — o alias precisa ser repetido aqui.
  resolve: {
    alias: { '@': resolve(import.meta.dirname, 'src') },
  },
  test: {
    // Domínio e importador são puros/locais: sem rede e sem Google Sheets.
    // O que fala com a planilha é verificado por scripts `verify:*`.
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
})
