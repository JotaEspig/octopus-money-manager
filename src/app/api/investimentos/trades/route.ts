import { NextResponse, type NextRequest } from 'next/server'
import { readInvestments } from '@/db/investments'
import { createTrade } from '@/investments/data/commands'
import { errorResponse } from '@/investments/lib/api'
import { createTradeSchema } from '@/investments/lib/schemas'
import { currentUser } from '@/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const DEFAULT_LIMIT = 15

/** Extrato, mais recente primeiro. É o que a tela mostra abaixo do formulário. */
export async function GET(request: NextRequest) {
  try {
    const limit = Number(request.nextUrl.searchParams.get('limit') ?? DEFAULT_LIMIT)
    const { db, userId } = await currentUser()
    const data = await readInvestments(db, userId)
    const trades = [...data.trades]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, Number.isFinite(limit) && limit > 0 ? limit : DEFAULT_LIMIT)
    return NextResponse.json({ trades, total: data.trades.length })
  } catch (error) {
    return errorResponse(error)
  }
}

/**
 * Registra uma operação. Ativo ou contrato novo pode vir no mesmo corpo
 * (comprar algo novo não deveria exigir dois passos) — tudo numa transação.
 */
export async function POST(request: NextRequest) {
  try {
    const body = createTradeSchema.parse(await request.json())
    const { db, userId } = await currentUser()
    const trade = await createTrade(db, userId, body)
    return NextResponse.json({ trade }, { status: 201 })
  } catch (error) {
    return errorResponse(error)
  }
}
