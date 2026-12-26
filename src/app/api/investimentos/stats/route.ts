import { NextResponse } from 'next/server'
import { loadInvestmentStats } from '@/investments/data/stats'
import { errorResponse } from '@/investments/lib/api'
import { currentUser } from '@/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Tudo da tela Estatísticas dos investimentos (`src/investments/data/stats.ts`). */
export async function GET() {
  try {
    const { db, userId } = await currentUser()
    return NextResponse.json(await loadInvestmentStats(db, userId))
  } catch (error) {
    return errorResponse(error)
  }
}
