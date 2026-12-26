import { NextResponse } from 'next/server'
import { errorResponse } from '@/investments/lib/api'
import { loadInvestmentStats } from '@/investments/sheets/stats'
import { investmentsSheets } from '@/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Tudo da tela Estatísticas dos investimentos (`src/investments/sheets/stats.ts`). */
export async function GET() {
  try {
    return NextResponse.json(await loadInvestmentStats(await investmentsSheets()))
  } catch (error) {
    return errorResponse(error)
  }
}
