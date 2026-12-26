import { accountBalances } from '@/domain/balances'
import type { Account, Category, Recurrence, Transaction } from '@/domain/types'
import type { Asset, FixedIncomeContract, Position, Trade } from '@/investments/domain/types'

/**
 * Relatório de conferência da importação (fase 4 do plano): o que veio da
 * planilha e o que ficou no banco têm de ser IGUAIS. Divergência em dado
 * gravado (contagens, saldos, operações, posições) BLOQUEIA a troca; diferença
 * de cotação/câmbio entre fontes só informa.
 */

export interface Check {
  label: string
  ok: boolean
  detail: string
  /** Bloqueia a troca se falhar. */
  blocking: boolean
}

interface FinanceSide {
  accounts: Account[]
  categories: Category[]
  transactions: Transaction[]
  recurrences: Recurrence[]
  archivedAccountIds: ReadonlySet<string>
  archivedCategoryIds: ReadonlySet<string>
  inactiveRecurrenceIds: ReadonlySet<string>
}

const byId = <T extends { id: string }>(list: readonly T[]) => [...list].sort((a, b) => a.id.localeCompare(b.id))
const normalizeTx = (t: Transaction) => ({ ...t, tags: [...new Set(t.tags)].sort(), sourceUids: [...new Set(t.sourceUids)].sort() })
const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((x) => b.has(x))

/** Primeiro item diferente entre duas listas (para o relatório dizer QUAL). */
function firstDiff<T extends { id: string }>(a: readonly T[], b: readonly T[], normalize: (x: T) => unknown = (x) => x): string | null {
  const bb = new Map(b.map((x) => [x.id, JSON.stringify(normalize(x))]))
  for (const x of a) {
    const other = bb.get(x.id)
    if (other === undefined) return `${x.id} não está no banco`
    if (other !== JSON.stringify(normalize(x))) return `${x.id} difere`
  }
  const aa = new Set(a.map((x) => x.id))
  const extra = b.find((x) => !aa.has(x.id))
  return extra ? `${extra.id} está no banco e não na planilha` : null
}

function listCheck<T extends { id: string }>(label: string, sheet: readonly T[], db: readonly T[], normalize?: (x: T) => unknown): Check {
  const diff = firstDiff(byId(sheet), byId(db), normalize)
  return { label, ok: diff === null, blocking: true, detail: diff ?? `${sheet.length} iguais` }
}

export function compareFinance(sheet: FinanceSide, db: FinanceSide, today: string): Check[] {
  const checks: Check[] = [
    listCheck('Contas', sheet.accounts, db.accounts),
    listCheck('Categorias', sheet.categories, db.categories),
    listCheck('Recorrências', sheet.recurrences, db.recurrences),
    listCheck('Lançamentos', sheet.transactions, db.transactions, normalizeTx),
    {
      label: 'Arquivadas / inativas',
      ok: sameSet(sheet.archivedAccountIds, db.archivedAccountIds) && sameSet(sheet.archivedCategoryIds, db.archivedCategoryIds) && sameSet(sheet.inactiveRecurrenceIds, db.inactiveRecurrenceIds),
      blocking: true,
      detail: `${sheet.archivedAccountIds.size} contas, ${sheet.archivedCategoryIds.size} categorias, ${sheet.inactiveRecurrenceIds.size} recorrências`,
    },
  ]
  for (const asOf of [today, undefined]) {
    const a = accountBalances(sheet.accounts, sheet.transactions, asOf)
    const b = accountBalances(db.accounts, db.transactions, asOf)
    const wrong = [...a].filter(([id, cents]) => b.get(id) !== cents)
    checks.push({
      label: asOf ? 'Saldo de cada conta hoje' : 'Saldo de cada conta com lançamentos futuros',
      ok: wrong.length === 0,
      blocking: true,
      detail: wrong.length === 0 ? `${a.size} contas iguais` : wrong.map(([id]) => id).join(', '),
    })
  }
  return checks
}

interface InvestmentsSide {
  trades: Trade[]
  assets: Asset[]
  contracts: FixedIncomeContract[]
  targets: ReadonlyMap<string, number>
  objectiveTargets: ReadonlyMap<string, number>
}

const withId = <T>(list: readonly T[], key: (x: T) => string) => list.map((x) => ({ ...x, id: key(x) }))
const sameMap = (a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>) => a.size === b.size && [...a].every(([k, v]) => Math.abs((b.get(k) ?? NaN) - v) < 1e-12)

export function compareInvestments(sheet: InvestmentsSide, db: InvestmentsSide): Check[] {
  return [
    listCheck('Operações', sheet.trades, db.trades),
    listCheck('Ativos', withId(sheet.assets, (a) => a.symbol), withId(db.assets, (a) => a.symbol)),
    listCheck(
      'Contratos de renda fixa',
      withId(sheet.contracts, (c) => c.symbol),
      withId(db.contracts, (c) => c.symbol),
      ({ marketValue: _ignored, ...rest }) => rest,
    ),
    {
      label: 'Metas de alocação',
      ok: sameMap(sheet.targets, db.targets) && sameMap(sheet.objectiveTargets, db.objectiveTargets),
      blocking: true,
      detail: `${sheet.targets.size} por classe, ${sheet.objectiveTargets.size} por objetivo`,
    },
  ]
}

/** Posição e custo têm de bater exatamente; valor de mercado só informa (fontes diferentes). */
export function comparePositions(sheet: readonly Position[], db: readonly Position[]): Check[] {
  const dbBy = new Map(db.map((p) => [p.symbol, p]))
  const wrong: string[] = []
  const valueDiffs: string[] = []
  for (const p of sheet) {
    const q = dbBy.get(p.symbol)
    if (!q || Math.abs(p.quantity - q.quantity) > 1e-6 || Math.abs(p.totalCostBRL - q.totalCostBRL) > 0.01 || Math.abs(p.avgPriceNative - q.avgPriceNative) > 1e-6) {
      wrong.push(p.symbol)
      continue
    }
    const rel = p.marketValueBRL ? q.marketValueBRL / p.marketValueBRL - 1 : 0
    if (Math.abs(rel) > 0.02) valueDiffs.push(`${p.symbol} ${(rel * 100).toFixed(1)}%`)
  }
  const sheetTotal = sheet.reduce((s, p) => s + p.marketValueBRL, 0)
  const dbTotal = db.reduce((s, p) => s + p.marketValueBRL, 0)
  return [
    { label: 'Posição, custo e preço médio', ok: wrong.length === 0 && sheet.length === db.length, blocking: true, detail: wrong.length ? wrong.join(', ') : `${sheet.length} posições iguais` },
    {
      label: 'Valor de mercado (fontes diferentes: GOOGLEFINANCE ao vivo × último fechamento e PTAX)',
      ok: valueDiffs.length === 0,
      blocking: false,
      detail: `planilha R$ ${sheetTotal.toFixed(2)} · banco R$ ${dbTotal.toFixed(2)} (${((dbTotal / (sheetTotal || 1) - 1) * 100).toFixed(2)}%)${valueDiffs.length ? ` · acima de 2%: ${valueDiffs.join(', ')}` : ''}`,
    },
  ]
}

/** Aba Histórico × histórico recalculado, nas datas da aba (só informa — ver a PoC). */
export function compareHistory(legacy: readonly { date: string; totalBRL: number }[], recomputed: ReadonlyMap<string, number>): Check {
  const diffs = legacy
    .filter((p) => p.totalBRL > 0 && recomputed.has(p.date))
    .map((p) => Math.abs(recomputed.get(p.date)! / p.totalBRL - 1))
    .sort((a, b) => a - b)
  if (diffs.length === 0) return { label: 'Histórico', ok: true, blocking: false, detail: 'sem pontos para comparar' }
  const median = diffs[Math.floor(diffs.length / 2)]!
  return {
    label: 'Histórico recalculado × aba Histórico',
    ok: median < 0.01,
    blocking: false,
    detail: `${diffs.length} pontos · mediana ${(median * 100).toFixed(2)}% · pior ${(diffs.at(-1)! * 100).toFixed(2)}% (operações retroativas explicam os picos)`,
  }
}
