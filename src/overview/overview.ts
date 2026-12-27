import { accountOverview, monthlySeries, netWorthSeries } from '@/domain/reports'
import type { FxTable } from '@/domain/fx'
import type { Account, AccountKind, Transaction } from '@/domain/types'
import { addMonths, monthOf } from '@/lib/dates'
import { toCents } from '@/lib/money'

/**
 * Visão geral: o patrimônio somando as DUAS áreas. Só lê — cada número
 * vem da autoridade do seu módulo (`src/domain/` para finanças,
 * `src/investments/domain/` para a carteira); aqui só se junta.
 *
 * Regras (docs/overview.md):
 *
 * - Patrimônio de finanças = saldo de TODAS as contas (inclui tipo
 *   `investment`: é dinheiro parado em corretora, que a carteira não registra),
 *   com cartões negativos quando há fatura.
 * - Carteira = valor de mercado em reais (`PortfolioSummary.totalBRL`).
 * - Histórico mensal: finanças pela projeção do ledger no fim de cada mês;
 *   carteira pelo último snapshot da aba Histórico dentro do mês. Mês sem
 *   snapshot fica `null` — não se inventa valor. O mês corrente usa o valor de
 *   agora dos dois lados.
 * - Área sem dados não entra (nem como zero) e a tela avisa.
 */

export interface FinanceInput {
  accounts: readonly Account[]
  archivedAccountIds: ReadonlySet<string>
  transactions: readonly Transaction[]
  /** Cotações das moedas das contas: conta em dólar entra em reais. */
  fx?: FxTable
}

export interface InvestmentsInput {
  /** Valor da carteira hoje, em reais. */
  totalBRL: number
  byClass: readonly { label: string; valueBRL: number }[]
  /** Snapshots da aba Histórico (`date` ISO, `totalBRL` em reais). */
  history: readonly { date: string; totalBRL: number }[]
}

export interface CompositionSlice {
  module: 'finance' | 'investments'
  label: string
  cents: number
}

export interface OverviewPoint {
  month: string
  financeCents: number | null
  investmentsCents: number | null
  /** Soma dos módulos presentes; `null` se algum deles não tem valor no mês. */
  totalCents: number | null
}

export interface Overview {
  today: string
  financeCents: number | null
  investmentsCents: number | null
  totalCents: number
  /** Parte positiva do patrimônio, por grupo de conta e por classe de ativo. */
  composition: CompositionSlice[]
  /** Dívidas de finanças (cartões e contas negativas), valor ≤ 0. */
  debtsCents: number
  series: OverviewPoint[]
  /** Receitas e despesas por mês (finanças), para o fluxo. */
  flows: { month: string; incomeCents: number; expenseCents: number }[]
}

/** Rótulo do grupo de conta na composição. Tipos raros caem em "Outros". */
const KIND_GROUP: Record<AccountKind, string> = {
  cash: 'Dinheiro',
  account: 'Contas',
  debit_card: 'Contas',
  prepaid: 'Contas',
  savings: 'Poupança/Reserva',
  investment: 'Conta investimento',
  overdraft: 'Outros',
  credit_card: 'Outros',
  loan: 'Outros',
  insurance: 'Outros',
  other: 'Outros',
}

/** Último snapshot da carteira dentro de cada mês. */
function lastSnapshotByMonth(history: InvestmentsInput['history']): Map<string, number> {
  const sorted = [...history].sort((a, b) => a.date.localeCompare(b.date))
  const out = new Map<string, number>()
  for (const point of sorted) out.set(monthOf(point.date), toCents(point.totalBRL))
  return out
}

export function buildOverview(
  finance: FinanceInput | null,
  investments: InvestmentsInput | null,
  today: string,
  months = 24,
): Overview {
  const currentMonth = monthOf(today)

  const accountsNow = finance ? accountOverview(finance.accounts, finance.archivedAccountIds, finance.transactions, today, finance.fx) : null
  const financeCents = accountsNow ? accountsNow.netWorthCents : null
  const investmentsCents = investments ? toCents(investments.totalBRL) : null

  const composition: CompositionSlice[] = []
  if (accountsNow) {
    const byGroup = new Map<string, number>()
    for (const row of accountsNow.rows) {
      if (row.balanceBrlCents <= 0) continue
      const group = KIND_GROUP[row.account.kind]
      byGroup.set(group, (byGroup.get(group) ?? 0) + row.balanceBrlCents)
    }
    for (const [label, cents] of byGroup) composition.push({ module: 'finance', label, cents })
  }
  if (investments) {
    for (const c of investments.byClass) {
      const cents = toCents(c.valueBRL)
      if (cents > 0) composition.push({ module: 'investments', label: c.label, cents })
    }
  }
  composition.sort((a, b) => b.cents - a.cents)

  const financeSeries = finance ? netWorthSeries(finance.transactions, currentMonth, months, { accounts: finance.accounts, fx: finance.fx ?? {} }) : null
  const snapshots = investments ? lastSnapshotByMonth(investments.history) : null

  const series: OverviewPoint[] = Array.from({ length: months }, (_, i) => {
    const month = monthOf(addMonths(`${currentMonth}-01`, i - (months - 1)))
    const isCurrent = month === currentMonth
    const f = finance ? (isCurrent ? financeCents : (financeSeries![i]?.cents ?? null)) : null
    const inv = investments ? (isCurrent ? investmentsCents : (snapshots!.get(month) ?? null)) : null
    const parts = [finance ? f : undefined, investments ? inv : undefined].filter((v) => v !== undefined)
    const totalCents = parts.length > 0 && parts.every((v) => v !== null) ? parts.reduce<number>((s, v) => s + (v as number), 0) : null
    return { month, financeCents: f, investmentsCents: inv, totalCents }
  })

  return {
    today,
    financeCents,
    investmentsCents,
    totalCents: (financeCents ?? 0) + (investmentsCents ?? 0),
    composition,
    debtsCents: accountsNow?.debtsCents ?? 0,
    series,
    flows: finance ? monthlySeries(finance.transactions, currentMonth, 12) : [],
  }
}
