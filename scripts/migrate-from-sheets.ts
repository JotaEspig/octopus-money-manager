/**
 * Importação única das planilhas para o banco (fase 4 de docs/plano-migracao-banco.md).
 *
 *   npm run migrate:sheets -- --dry-run   # importa num banco em memória e só mostra o relatório
 *   npm run migrate:sheets                # grava em data/octopus.db
 *   npm run migrate:sheets -- --force     # reimporta por cima de um banco que já tem dados
 *
 * Só LÊ as planilhas (as escolhidas no `npm run auth:login`). Termina com o
 * relatório de conferência; falha bloqueante sai com código 1.
 */
import { openDb } from '@/db/client'
import { localDate } from '@/lib/dates'
import { blockingFailures, existingTransactions, importFromSheets } from '@/migration/from-sheets'
import { googleIdentity } from '@/server/identity'
import { authFromRefreshToken } from '@/sheets/auth'
import { cliContext, readCliToken } from '@/sheets/cli-auth'

const dryRun = process.argv.includes('--dry-run')
const force = process.argv.includes('--force')

const token = readCliToken()
const auth = authFromRefreshToken(token.refreshToken)
const user = await googleIdentity(auth)
const finance = token.spreadsheets.finance || process.env.MONEY_SPREADSHEET_ID ? cliContext('finance') : null
const investments = token.spreadsheets.investments || process.env.INVESTMENTS_SPREADSHEET_ID ? cliContext('investments') : null

const { db, client } = await openDb(dryRun ? ':memory:' : undefined)
try {
  if (!dryRun && !force && (await existingTransactions(db, user.sub)) > 0) {
    console.error('\n✗ O banco já tem dados desta conta. Use --force para reimportar por cima (a planilha vence).\n')
    process.exit(1)
  }
  console.log(`\n${dryRun ? 'Simulação (banco em memória)' : 'Importando para data/octopus.db'} — ${user.email}`)
  console.log(`  finanças: ${finance ? 'sim' : 'sem planilha'} · investimentos: ${investments ? 'sim' : 'sem planilha'}\n`)

  const started = Date.now()
  const s = await importFromSheets(db, user, { finance, investments }, { today: localDate(Date.now()) })
  console.log(`Finanças: ${s.finance.accounts} contas, ${s.finance.categories} categorias, ${s.finance.transactions} lançamentos (+${s.finance.deletedTransactions} excluídos), ${s.finance.recurrences} recorrências`)
  console.log(`Investimentos: ${s.investments.assets} ativos, ${s.investments.contracts} contratos, ${s.investments.trades} operações, ${s.investments.legacyHistory} pontos da aba Histórico`)
  const m = s.catchUp.market
  console.log(`Recuperação: ${s.catchUp.recurrences} recorrências geradas · ${m?.requests ?? 0} requisições de mercado · histórico ${s.catchUp.history ? `${s.catchUp.history.from} → ${s.catchUp.history.to} (${s.catchUp.history.days} dias)` : '—'}`)
  for (const w of s.catchUp.warnings) console.log(`  ! ${w}`)

  console.log('\nConferência')
  for (const c of s.checks) console.log(`  ${c.ok ? '✓' : c.blocking ? '✗' : '!'} ${c.label}: ${c.detail}`)
  const failures = blockingFailures(s.checks)
  console.log(`\n${failures.length === 0 ? '✓ Tudo o que é dado gravado bate.' : `✗ ${failures.length} divergência(s) bloqueante(s): NÃO troque para o banco.`} (${((Date.now() - started) / 1000).toFixed(1)} s)\n`)
  process.exitCode = failures.length === 0 ? 0 : 1
} finally {
  client.close()
}
