import { NextResponse, type NextRequest } from 'next/server'
import { updateContract } from '@/investments/data/commands'
import { errorResponse } from '@/investments/lib/api'
import { contractUpdateSchema } from '@/investments/lib/schemas'
import { currentUser } from '@/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Edita um contrato de renda fixa (tela Cadastro). Taxa ou indexador novos refazem o histórico. */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ symbol: string }> }) {
  try {
    const { symbol } = await params
    const patch = contractUpdateSchema.parse(await request.json())
    const { db, userId } = await currentUser()
    return NextResponse.json({ contract: await updateContract(db, userId, decodeURIComponent(symbol), patch) })
  } catch (error) {
    return errorResponse(error)
  }
}
