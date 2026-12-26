import { NextResponse, type NextRequest } from 'next/server'
import { ASSET_CLASSES, type AssetClass } from '@/investments/domain/types'
import { errorResponse } from '@/investments/lib/api'
import { currentUser } from '@/server/request'
import { today } from '@/investments/lib/dates'
import { loadPortfolio } from '@/investments/data/load'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Carteira consolidada. `?class=etf` filtra por classe.
 *
 * O servidor MCP não passa por aqui — ele importa `loadPortfolio` direto, para
 * responder ao agente mesmo com o `next dev` desligado. Esta rota existe para
 * a interface e para depurar à mão com curl.
 */
export async function GET(request: NextRequest) {
  try {
    const requested = request.nextUrl.searchParams.get('class')
    if (requested && !ASSET_CLASSES.includes(requested as AssetClass)) {
      return NextResponse.json(
        { error: `Classe inválida: ${requested}. Use uma de ${ASSET_CLASSES.join(', ')}.` },
        { status: 400 },
      )
    }

    const { db, userId } = await currentUser()

    const { positions, summary } = await loadPortfolio(db, userId, today())
    const filtered = requested
      ? positions.filter((position) => position.assetClass === requested)
      : positions

    return NextResponse.json({ summary, positions: filtered })
  } catch (error) {
    return errorResponse(error)
  }
}
