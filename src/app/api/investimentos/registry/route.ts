import { NextResponse } from 'next/server'
import { readInvestments } from '@/db/investments'
import { errorResponse } from '@/investments/lib/api'
import { currentUser } from '@/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Ativos e contratos completos, para a tela Cadastro. */
export async function GET() {
  try {
    const { db, userId } = await currentUser()
    const { assets, contracts } = await readInvestments(db, userId)
    return NextResponse.json({ assets, contracts })
  } catch (error) {
    return errorResponse(error)
  }
}
