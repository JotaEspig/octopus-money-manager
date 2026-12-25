import { NextResponse, type NextRequest } from 'next/server'
import { errorResponse } from '@/lib/api'
import { withSheets } from '@/server/request'
import { createTransactionSchema } from '@/lib/schemas'
import { createTransactions } from '@/server/commands'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Cria um lançamento. Compra parcelada vira N lançamentos (um por mês) e
 * recorrência mensal vira regra + primeira ocorrência — tudo numa gravação só.
 */
export async function POST(request: NextRequest) {
  try {
    return await withSheets(async () => {
      const input = createTransactionSchema.parse(await request.json())
      return NextResponse.json(await createTransactions(input), { status: 201 })
    })
  } catch (error) {
    return errorResponse(error)
  }
}
