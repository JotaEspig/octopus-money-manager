/**
 * Liga as operações antigas a contas de investimento do Finanças.
 *
 * Antes, a corretora era um texto no ativo (`instruments.broker`); agora cada
 * operação aponta para uma conta do tipo Investimento (`trades.account_id`),
 * que é o caixa daquela corretora. Este script faz a passagem, uma vez:
 *
 * - agrupa as operações sem conta pela corretora (texto) do ativo, sem ligar
 *   para maiúsculas/acentos ("RIco" = "Rico");
 * - reaproveita a conta de investimento de mesmo nome ou planeja criar uma;
 * - ativo sem corretora (renda fixa nunca teve o campo) vai para a conta de
 *   `--sem-corretora=<nome>`; sem a opção, essas operações ficam de fora;
 * - `--mapear=<texto>=<conta>` manda a corretora de um texto para uma conta de
 *   outro nome (ex.: o caixa em dólar de uma corretora no exterior).
 *
 * Por padrão só MOSTRA o plano. `--apply` grava (numa transação).
 *
 * Depois de ligar, o saldo das contas novas fica negativo: as compras já saem
 * do caixa, mas o aporte ainda é despesa no banco. O passo seguinte é
 * transformar essas despesas em transferências banco → corretora (pelo app ou
 * pelo MCP `money_update_transaction`) e, sobrando diferença, um ajuste.
 *
 *   npm run link:brokers -- [--sem-corretora=Rico] [--mapear="Avenue=Avenue (dólar)"] [--apply]
 */
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { inTransaction, saveAccounts } from '@/db/finance'
import { getDb } from '@/db/instance'
import { accounts, instruments, trades } from '@/db/schema'
import { ACCOUNT_KIND_LABEL, normalizeLabel } from '@/domain/labels'
import type { Account } from '@/domain/types'
import { tradeCashCents } from '@/investments/domain/cash'
import type { Trade } from '@/investments/domain/types'
import { formatBRL } from '@/lib/money'
import { localUserId } from '@/server/local-user'

const args = process.argv.slice(2)
const apply = args.includes('--apply')
const fallback = args.find((a) => a.startsWith('--sem-corretora='))?.slice('--sem-corretora='.length).trim() || null
/** Texto da corretora (normalizado) → nome da conta. */
const renames = new Map(
  args
    .filter((a) => a.startsWith('--mapear='))
    .map((a) => a.slice('--mapear='.length).split('='))
    .filter((p): p is [string, string] => p.length === 2 && Boolean(p[0]?.trim() && p[1]?.trim()))
    .map(([from, to]) => [normalizeLabel(from), to.trim()]),
)

const db = await getDb()
const userId = await localUserId(db)

const [instrumentRows, accountRows, tradeRows] = await Promise.all([
  db.select({ symbol: instruments.symbol, broker: instruments.broker }).from(instruments).where(eq(instruments.userId, userId)),
  db.select().from(accounts).where(eq(accounts.userId, userId)),
  db
    .select()
    .from(trades)
    .where(and(eq(trades.userId, userId), isNull(trades.accountId), isNull(trades.deletedAt)))
    .orderBy(trades.date),
])

const brokerOf = new Map(instrumentRows.map((r) => [r.symbol, r.broker.trim()]))

interface Group {
  /** Grafias encontradas, com contagem — a mais comum dá nome à conta nova. */
  spellings: Map<string, number>
  trades: typeof tradeRows
}
const groups = new Map<string, Group>()
const orphans: typeof tradeRows = []

for (const t of tradeRows) {
  const text = brokerOf.get(t.symbol) || fallback
  const name = text ? (renames.get(normalizeLabel(text)) ?? text) : null
  if (!name) {
    orphans.push(t)
    continue
  }
  const key = normalizeLabel(name)
  const g: Group = groups.get(key) ?? { spellings: new Map(), trades: [] }
  g.spellings.set(name, (g.spellings.get(name) ?? 0) + 1)
  g.trades.push(t)
  groups.set(key, g)
}

let order = Math.max(0, ...accountRows.map((a) => a.sortOrder))
const toCreate: Account[] = []
const links: { accountId: string; tradeIds: string[] }[] = []

console.log(apply ? 'Gravando:\n' : 'Plano (nada gravado; rode com --apply):\n')

for (const [key, g] of groups) {
  const name = [...g.spellings].sort((a, b) => b[1] - a[1])[0]![0]
  const existing = accountRows.find((a) => normalizeLabel(a.name) === key)
  if (existing && existing.kind !== 'investment') {
    console.log(`✗ "${existing.name}" já existe e não é do tipo Investimento — mude o tipo ou renomeie antes. ${g.trades.length} operações puladas.\n`)
    continue
  }
  let accountId = existing?.id
  if (!accountId) {
    accountId = randomUUID()
    toCreate.push({
      id: accountId,
      name,
      kind: 'investment',
      groupName: ACCOUNT_KIND_LABEL.investment,
      closingDay: null,
      dueDay: null,
      linkedAccountId: null,
      order: ++order,
      currency: 'BRL',
    })
  }
  const cash = g.trades.reduce((sum, r) => sum + tradeCashCents({ ...r, accountId } as Trade), 0)
  const symbols = [...new Set(g.trades.map((t) => t.symbol))]
  console.log(`${existing ? '•' : '+'} ${name} (${existing ? 'conta existente' : 'conta nova, tipo Investimento'})`)
  console.log(`    ${g.trades.length} operações de ${g.trades[0]!.date} a ${g.trades.at(-1)!.date} · ${symbols.length} ativos`)
  console.log(`    efeito no caixa: ${formatBRL(cash)} (negativo: as compras levaram mais do que vendas e proventos trouxeram)`)
  if (g.spellings.size > 1) console.log(`    grafias juntadas: ${[...g.spellings.keys()].map((s) => `"${s}"`).join(', ')}`)
  console.log()
  links.push({ accountId, tradeIds: g.trades.map((t) => t.id) })
}

if (orphans.length > 0) {
  const symbols = [...new Set(orphans.map((t) => t.symbol))]
  console.log(`? ${orphans.length} operações de ativos sem corretora (${symbols.length} ativos, ex.: ${symbols.slice(0, 3).join(', ')}).`)
  console.log('  Use --sem-corretora=<nome da conta> para ligá-las.\n')
}

if (tradeRows.length === 0) console.log('Nenhuma operação sem conta. Nada a fazer.')

if (apply && links.length > 0) {
  const at = new Date().toISOString()
  await inTransaction(db, async (tx) => {
    if (toCreate.length > 0) await saveAccounts(tx, userId, toCreate, new Set(), at)
    for (const l of links) {
      await tx
        .update(trades)
        .set({ accountId: l.accountId, updatedAt: at })
        .where(and(eq(trades.userId, userId), inArray(trades.id, l.tradeIds)))
    }
  })
  console.log(`Feito: ${toCreate.length} contas criadas, ${links.reduce((n, l) => n + l.tradeIds.length, 0)} operações ligadas.`)
  console.log('Próximo passo: as despesas de aporte viram transferências banco → corretora.')
}
