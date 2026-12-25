/**
 * Lê a planilha de volta e confere: (1) nenhuma linha com erro, (2) igual ao
 * backup, (3) saldos iguais, (4) fórmulas derivadas `Mês` e `Valor assinado`
 * batendo com o domínio, linha a linha.
 *
 *   npm run verify:sheet [-- <arquivo.mmbak>]
 */
import { isDeepStrictEqual } from 'node:util'
import { accountBalances } from '@/domain/balances'
import { readMmbak } from '@/import/mmbak'
import { formatBRL } from '@/lib/money'
import { readValues } from '@/sheets/client'
import { cliContext } from '@/sheets/cli-auth'
import { parseSheetDate } from '@/sheets/codec'
import { readAll } from '@/sheets/repositories'
import { verifyViews } from '@/sheets/views-verify'
import { TRANSACTIONS_SHEET, columnIndex, columnLetter, ref } from '@/sheets/schema'

const ctx = cliContext()
const failures: string[] = []
const check = (ok: boolean, label: string) => {
  console.log(`${ok ? 'OK ' : 'ERRO'}  ${label}`)
  if (!ok) failures.push(label)
}

const sheet = await readAll(ctx)
console.log(`Planilha: ${sheet.accounts.length} contas · ${sheet.categories.length} categorias · ${sheet.transactions.length} lançamentos · ${sheet.recurrences.length} recorrências`)
check(sheet.issues.length === 0, `nenhuma linha com problema (${sheet.issues.length})`)
for (const i of sheet.issues.slice(0, 10)) console.log(`      ${i.sheet} linha ${i.row}: ${i.messages.join('; ')}`)

const path = process.argv.slice(2).find((a) => !a.startsWith('--'))
if (path) {
  const b = readMmbak(path)
  const same = <T extends { id: string }>(label: string, mine: T[], theirs: T[]) => {
    const byId = new Map(theirs.map((x) => [x.id, x]))
    const diff = mine.filter((x) => !isDeepStrictEqual(byId.get(x.id), x))
    check(mine.length === theirs.length && diff.length === 0, `${label}: planilha == backup (${theirs.length}, ${diff.length} divergentes)`)
  }
  same('contas', b.accounts, sheet.accounts)
  same('categorias', b.categories, sheet.categories)
  same('lançamentos', b.transactions, sheet.transactions)
  same('recorrências', b.recurrences, sheet.recurrences)

  const asOf = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })
  const fromSheet = accountBalances(sheet.accounts, sheet.transactions, asOf)
  const fromBackup = accountBalances(b.accounts, b.transactions, asOf)
  const wrong = b.accounts.filter((a) => fromSheet.get(a.id) !== fromBackup.get(a.id))
  check(wrong.length === 0, `saldos de ${b.accounts.length} contas iguais em ${asOf}`)
  for (const a of b.accounts.filter((x) => fromSheet.get(x.id)).slice(0, 3)) {
    console.log(`      ${a.name.padEnd(16)} ${formatBRL(fromSheet.get(a.id) ?? 0)}`)
  }
}

// Fórmulas derivadas: compara cada linha com o que o domínio calcularia.
const spec = TRANSACTIONS_SHEET
const lastCol = columnLetter(spec.columns.length - 1)
const rows = await readValues(ctx, ref(spec.title, `A2:${lastCol}`))
const idx = (k: string) => columnIndex(spec, k)
const byId = new Map(sheet.transactions.map((t) => [t.id, t]))
let badFormula = 0
let checked = 0
for (const row of rows) {
  const t = byId.get(String(row[idx('id')] ?? ''))
  if (!t) continue
  checked++
  const sign = t.kind === 'expense' ? -1 : t.kind === 'transfer' ? 0 : 1
  const expected = t.excludeFromReports ? 0 : (sign * t.amountCents) / 100
  const month = row[idx('month')]
  const signed = row[idx('signedAmount')]
  if (month !== t.date.slice(0, 7) || typeof signed !== 'number' || Math.abs(signed - expected) > 0.005) {
    badFormula++
    if (badFormula <= 5) console.log(`      linha de ${t.id}: Mês=${JSON.stringify(month)} Valor assinado=${JSON.stringify(signed)} (esperado ${t.date.slice(0, 7)} / ${expected})`)
  }
}
check(checked > 0 || sheet.transactions.length === 0, `fórmulas conferidas em ${checked} linhas`)
check(badFormula === 0, `fórmulas Mês e Valor assinado corretas (${badFormula} erradas)`)
void parseSheetDate

// Abas de apresentação: cada número exibido contra o domínio.
console.log('\nAbas de apresentação:')
for (const c of await verifyViews(ctx, sheet)) {
  check(c.ok, c.label)
  if (!c.ok && c.detail) console.log(`      ${c.detail}`)
}

if (failures.length > 0) {
  console.log(`\n${failures.length} verificação(ões) falharam.`)
  process.exit(1)
}
console.log('\nTudo certo.')
