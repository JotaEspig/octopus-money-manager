import { NextResponse, type NextRequest } from 'next/server'
import { errorResponse } from '@/lib/api'
import { withSheets } from '@/server/request'
import { accountInputSchema } from '@/lib/schemas'
import { saveAccount } from '@/server/commands'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Cria uma conta, cartão ou reserva (com saldo inicial opcional, que vira um ajuste). */
export async function POST(request: NextRequest) {
  try {
    return await withSheets(async () => {
      const input = accountInputSchema.parse(await request.json())
      return NextResponse.json(await saveAccount(input, null), { status: 201 })
    })
  } catch (error) {
    return errorResponse(error)
  }
}
