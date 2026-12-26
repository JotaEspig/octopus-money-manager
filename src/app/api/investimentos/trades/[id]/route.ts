import { NextResponse, type NextRequest } from 'next/server'
import { removeTrade } from '@/investments/data/commands'
import { errorResponse } from '@/investments/lib/api'
import { currentUser } from '@/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Desfazer um lançamento errado (lógico: fica no banco como excluído).
 *
 * Não é como se registra uma venda — para isso existe o tipo `sell`. Por isso
 * a interface só oferece o botão nas operações recentes.
 */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const { db, userId } = await currentUser()
    if (!(await removeTrade(db, userId, id))) {
      return NextResponse.json({ error: `Operação ${id} não encontrada` }, { status: 404 })
    }
    return NextResponse.json({ removed: id })
  } catch (error) {
    return errorResponse(error)
  }
}
