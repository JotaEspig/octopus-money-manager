/**
 * Importa um backup .mmbak para a planilha. Só acrescenta (idempotente).
 *
 *   npm run sheet:import -- <arquivo.mmbak> [--dry-run]
 */
import { readMmbak } from '@/import/mmbak'
import { createContext } from '@/sheets/client'
import { importBackup } from '@/sheets/import'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const path = args.find((a) => !a.startsWith('--'))
if (!path) {
  console.error('Uso: npm run sheet:import -- <arquivo.mmbak> [--dry-run]')
  process.exit(1)
}

const backup = readMmbak(path)
if (backup.warnings.length > 0) {
  console.log(`Avisos do backup (${backup.warnings.length}):`)
  for (const w of backup.warnings.slice(0, 10)) console.log(`  - ${w}`)
}
const r = await importBackup(createContext(), backup, { dryRun })
console.log(dryRun ? '\nSimulação (nada foi escrito):' : '\nImportação concluída:')
for (const [name, c] of Object.entries({ contas: r.accounts, categorias: r.categories, lançamentos: r.transactions, recorrências: r.recurrences })) {
  console.log(`  ${name.padEnd(13)} +${c.added} novos · ${c.alreadyThere} já existiam`)
}
if (r.existingIssues.length > 0) {
  console.log(`\nAtenção: ${r.existingIssues.length} linha(s) com problema já na planilha (rode npm run verify:sheet).`)
}
