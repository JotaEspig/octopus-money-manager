/**
 * `npm run inv:install` — constrói a estrutura da planilha de investimentos e
 * instala/atualiza o Apps Script dela.
 *
 * Mesmo código que a tela Planilha executa; existe como CLI para poder rodar
 * sem subir o Next. Credencial e planilha vêm do `npm run auth:login`.
 */

import { bootstrapSpreadsheet } from '../../src/investments/sheets/bootstrap'
import { MANUAL_SCRIPT_NOTICE, hasManualScript } from '../../src/investments/sheets/connect'
import { diagnose } from '../../src/investments/sheets/diagnose'
import { INVESTMENTS_SCRIPT } from '../../src/investments/sheets/script'
import { cliContext } from '../../src/sheets/cli-auth'
import { ensureScript } from '../../src/sheets/script-install'

const SYMBOL: Record<string, string> = { ok: '✓', warn: '!', error: '✗' }

async function main() {
  const context = cliContext('investments')

  console.log('\nDiagnóstico\n')
  const before = await diagnose(context)
  for (const check of before.checks) {
    console.log(`  ${SYMBOL[check.status]} ${check.label.padEnd(26)} ${check.detail}`)
  }

  if (before.checks.some((check) => check.status === 'error')) {
    console.error('\nCorrija os itens acima antes de instalar.\n')
    process.exit(1)
  }

  console.log('\nInstalando\n')
  const report = await bootstrapSpreadsheet(context)
  for (const action of report.actions) console.log(`  ✓ ${action}`)
  for (const warning of report.warnings) console.log(`  ! ${warning}`)

  if (await hasManualScript(context)) {
    console.log(`  ! Apps Script não instalado: ${MANUAL_SCRIPT_NOTICE}`)
  } else {
    const script = await ensureScript(context, { force: process.argv.includes('--force-script') }, INVESTMENTS_SCRIPT)
    console.log(`  ✓ Apps Script ${script.status === 'current' ? 'já atualizado' : script.status === 'created' ? 'criado' : 'atualizado'}: ${script.editorUrl}`)
  }

  console.log(`\nPronto — ${report.spreadsheetTitle}`)
  console.log(`  ${report.spreadsheetUrl}\n`)
}

main().catch((error: unknown) => {
  console.error(`\n✗ ${error instanceof Error ? error.message : String(error)}\n`)
  process.exit(1)
})
