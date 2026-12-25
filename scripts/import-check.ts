/**
 * Confere um backup .mmbak SEM escrever em lugar nenhum: contagens, saldo por
 * conta, faturas de cartão e avisos. Use para validar o importador contra os
 * números que o app do celular mostra.
 *
 *   npm run import:check -- ~/Downloads/MMAuto[...].mmbak [AAAA-MM-DD]
 */
import { accountBalances } from '@/domain/balances'
import { cardStatements } from '@/domain/card'
import { readMmbak } from '@/import/mmbak'
import { decodeAccount, decodeCategory, decodeTransaction, encodeAccount, encodeCategory, encodeTransaction } from '@/sheets/codec'
import { isDeepStrictEqual } from 'node:util'
import { formatBRL } from '@/lib/money'

const [path, asOfArg] = process.argv.slice(2)
if (!path) {
  console.error('Uso: npm run import:check -- <arquivo.mmbak> [AAAA-MM-DD]')
  process.exit(1)
}
const asOf = asOfArg ?? new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })

const b = readMmbak(path)
const kinds = Object.entries(Object.groupBy(b.transactions, (t) => t.kind)).map(([k, v]) => `${k}=${v?.length}`)
console.log(`Contas ${b.accounts.length} · categorias ${b.categories.length} · lançamentos ${b.transactions.length} (${kinds.join(', ')}) · recorrências ${b.recurrences.length}`)
console.log(`Parcelas: ${b.transactions.filter((t) => t.installment).length} lançamentos em ${new Set(b.transactions.filter((t) => t.installment).map((t) => t.installment?.groupId)).size} compras`)

console.log(`\nSaldo por conta em ${asOf}:`)
const balances = accountBalances(b.accounts, b.transactions, asOf)
for (const a of b.accounts) console.log(`  ${a.name.padEnd(40)} ${a.groupName.padEnd(10)} ${formatBRL(balances.get(a.id) ?? 0).padStart(14)}`)

for (const card of b.accounts.filter((a) => a.kind === 'credit_card' && a.closingDay !== null && a.dueDay !== null && a.closingDay !== 1)) {
  console.log(`\nFaturas — ${card.name.trim()} (fecha ${card.closingDay}, vence ${card.dueDay}):`)
  for (const s of cardStatements(card, b.transactions)) {
    console.log(`  ${s.id}  vence ${s.dueOn}  ${formatBRL(s.totalCents).padStart(12)}  pago ${formatBRL(s.paidCents).padStart(12)}  ${s.status}`)
  }
}

console.log(`\nAvisos (${b.warnings.length}):`)
for (const w of b.warnings.slice(0, 20)) console.log(`  - ${w}`)

// Ida e volta pelo codec da planilha: o que gravamos é exatamente o que lemos de volta?
const catalog = { accounts: b.accounts, categories: b.categories }
const stamp = new Date().toISOString()
const bad: string[] = []
for (const t of b.transactions) {
  const d = decodeTransaction(encodeTransaction(t, catalog, { updatedAt: stamp }), catalog)
  if (!isDeepStrictEqual(d.value, t)) bad.push(`lançamento ${t.id}: ${d.errors.join('; ') || 'valor diferente'}`)
}
for (const a of b.accounts) if (!isDeepStrictEqual(decodeAccount(encodeAccount(a, b.accounts), b.accounts).value, a)) bad.push(`conta ${a.name}`)
for (const c of b.categories) if (!isDeepStrictEqual(decodeCategory(encodeCategory(c, b.categories), b.categories).value, c)) bad.push(`categoria ${c.name}`)
console.log(`\nIda e volta pelo codec: ${bad.length === 0 ? 'OK' : `${bad.length} divergência(s)`} (${b.transactions.length} lançamentos, ${b.accounts.length} contas, ${b.categories.length} categorias)`)
for (const m of bad.slice(0, 15)) console.log(`  - ${m}`)
if (bad.length > 0) process.exitCode = 1
