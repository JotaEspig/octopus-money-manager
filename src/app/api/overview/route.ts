import { NextResponse } from 'next/server'
import { readFinance } from '@/db/finance'
import { readHistory } from '@/db/history'
import { loadPortfolio } from '@/investments/data/load'
import { errorResponse } from '@/lib/api'
import { localDate } from '@/lib/dates'
import { currentUser } from '@/server/request'
import { buildOverview, type FinanceInput, type InvestmentsInput, type Overview } from '@/overview/overview'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Por que um módulo ficou de fora: ainda sem dados, ou a leitura falhou. */
export type ModuleStatus = { ok: true } | { ok: false; missing: boolean; error: string }

export interface OverviewResponse {
  overview: Overview
  finance: ModuleStatus
  investments: ModuleStatus
  loadedAt: string
}

const failed = (error: unknown): ModuleStatus => ({ ok: false, missing: false, error: error instanceof Error ? error.message : String(error) })
const empty = (what: string): ModuleStatus => ({ ok: false, missing: true, error: `${what} ainda não tem dados.` })

/**
 * Visão geral: lê as duas áreas do banco. A falha de uma não derruba a tela —
 * o módulo some do total e a interface diz por quê.
 */
export async function GET() {
  try {
    const { db, userId } = await currentUser()
    const today = localDate(Date.now())

    const [finance, investments] = await Promise.allSettled([
      (async (): Promise<FinanceInput | null> => {
        const data = await readFinance(db, userId, { withTrades: true })
        return data.accounts.length === 0 ? null : { accounts: data.accounts, archivedAccountIds: data.archivedAccountIds, transactions: data.transactions, fx: data.fx }
      })(),
      (async (): Promise<InvestmentsInput | null> => {
        const [{ summary, data }, { history }] = await Promise.all([loadPortfolio(db, userId, today), readHistory(db, userId)])
        return data.trades.length === 0 ? null : { totalBRL: summary.totalBRL, byClass: summary.byClass, history }
      })(),
    ])

    const financeInput = finance.status === 'fulfilled' ? finance.value : null
    const investmentsInput = investments.status === 'fulfilled' ? investments.value : null
    const body: OverviewResponse = {
      overview: buildOverview(financeInput, investmentsInput, today),
      finance: finance.status === 'rejected' ? failed(finance.reason) : financeInput ? { ok: true } : empty('Finanças'),
      investments: investments.status === 'rejected' ? failed(investments.reason) : investmentsInput ? { ok: true } : empty('Investimentos'),
      loadedAt: new Date().toISOString(),
    }
    return NextResponse.json(body)
  } catch (error) {
    return errorResponse(error)
  }
}
