/**
 * Cria/atualiza a planilha: abas de DADOS (estrutura, formatos, listas) e
 * reconstrói as abas de APRESENTAÇÃO inteiras. Idempotente.
 */
import { installSheet } from '@/sheets/bootstrap'
import { createContext } from '@/sheets/client'
import { installViews } from '@/sheets/views-install'

const ctx = createContext()
const data = await installSheet(ctx)
const views = await installViews(ctx)
console.log('Instalação concluída:')
for (const l of [...data.lines, ...views]) console.log(`  - ${l}`)
