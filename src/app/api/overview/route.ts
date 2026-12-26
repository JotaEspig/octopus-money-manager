import { NextResponse, type NextRequest } from 'next/server'
import { loadPortfolio } from '@/investments/sheets/portfolio'
import { readPerformanceSeries } from '@/investments/sheets/repositories'
import { errorResponse } from '@/lib/api'
import { localDate } from '@/lib/dates'
import { NoSpreadsheetError } from '@/lib/errors'
import { requireSession, sheetsFor, withSheets } from '@/server/request'
import { getData } from '@/server/store'
import { buildOverview, type FinanceInput, type InvestmentsInput, type Overview } from '@/overview/overview'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Por que um módulo ficou de fora: sem planilha escolhida, ou a leitura falhou. */
export type ModuleStatus = { ok: true; spreadsheetUrl: string } | { ok: false; missing: boolean; error: string }

export interface OverviewResponse {
  overview: Overview
  finance: ModuleStatus
  investments: ModuleStatus
  loadedAt: string
}

const url = (id: string) => `https://docs.google.com/spreadsheets/d/${id}`

function failed(error: unknown): ModuleStatus {
  return { ok: false, missing: error instanceof NoSpreadsheetError, error: error instanceof Error ? error.message : String(error) }
}

/**
 * Visão geral: lê as duas planilhas em paralelo. A falha de uma não derruba a
 * tela — o módulo some do total e a interface diz por quê. `?fresh=1` ignora o
 * cache de finanças (a carteira não tem cache).
 */
export async function GET(request: NextRequest) {
  try {
    const session = await requireSession()
    const fresh = request.nextUrl.searchParams.get('fresh') === '1'

    const [finance, investments] = await Promise.allSettled([
      withSheets(async (): Promise<FinanceInput> => {
        const data = await getData({ fresh })
        return { accounts: data.accounts, archivedAccountIds: data.archivedAccountIds, transactions: data.transactions }
      }),
      (async (): Promise<InvestmentsInput> => {
        const ctx = sheetsFor(session, 'investments')
        const [{ summary }, { history }] = await Promise.all([loadPortfolio(ctx), readPerformanceSeries(ctx)])
        return { totalBRL: summary.totalBRL, byClass: summary.byClass, history }
      })(),
    ])

    const body: OverviewResponse = {
      overview: buildOverview(
        finance.status === 'fulfilled' ? finance.value : null,
        investments.status === 'fulfilled' ? investments.value : null,
        localDate(Date.now()),
      ),
      finance: finance.status === 'fulfilled' ? { ok: true, spreadsheetUrl: url(session.spreadsheets.finance!) } : failed(finance.reason),
      investments:
        investments.status === 'fulfilled' ? { ok: true, spreadsheetUrl: url(session.spreadsheets.investments!) } : failed(investments.reason),
      loadedAt: new Date().toISOString(),
    }
    return NextResponse.json(body)
  } catch (error) {
    return errorResponse(error)
  }
}
