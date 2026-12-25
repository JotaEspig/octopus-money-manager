/**
 * Cria/atualiza a planilha: abas de DADOS (estrutura, formatos, listas) e
 * reconstrói as abas de APRESENTAÇÃO inteiras e instala/atualiza o Apps Script.
 * Idempotente.
 */
import { installSheet } from '@/sheets/bootstrap'
import { cliContext } from '@/sheets/cli-auth'
import { ensureScript } from '@/sheets/script-install'
import { installViews } from '@/sheets/views-install'

const ctx = cliContext()
const data = await installSheet(ctx)
const views = await installViews(ctx)
const script = await ensureScript(ctx)
console.log('Instalação concluída:')
for (const l of [...data.lines, ...views, `Apps Script: ${script.status} (${script.editorUrl})`]) console.log(`  - ${l}`)
