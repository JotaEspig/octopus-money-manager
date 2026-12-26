import { NextResponse } from 'next/server'
import { readInvestments } from '@/db/investments'
import { errorResponse } from '@/investments/lib/api'
import { currentUser } from '@/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Alimenta o seletor de ativo do formulário — ações/ETFs e contratos de RF juntos. */
export async function GET() {
  try {
    const { db, userId } = await currentUser()
    const data = await readInvestments(db, userId)
    return NextResponse.json({
      assets: data.assets,
      contracts: data.contracts.map(({ symbol, name, issuer, indexer, maturity }) => ({ symbol, name, issuer, indexer, maturity })),
    })
  } catch (error) {
    return errorResponse(error)
  }
}
