import { NextResponse, type NextRequest } from 'next/server'
import { updateAsset } from '@/investments/data/commands'
import { errorResponse } from '@/investments/lib/api'
import { assetUpdateSchema } from '@/investments/lib/schemas'
import { currentUser } from '@/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Edita nome, corretora, objetivo e bolsa de um ativo (tela Cadastro). */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ symbol: string }> }) {
  try {
    const { symbol } = await params
    const patch = assetUpdateSchema.parse(await request.json())
    const { db, userId } = await currentUser()
    return NextResponse.json({ asset: await updateAsset(db, userId, decodeURIComponent(symbol), patch) })
  } catch (error) {
    return errorResponse(error)
  }
}
