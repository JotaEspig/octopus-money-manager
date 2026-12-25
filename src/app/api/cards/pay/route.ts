import { NextResponse, type NextRequest } from 'next/server'
import { errorResponse } from '@/lib/api'
import { withSheets } from '@/server/request'
import { payCardSchema } from '@/lib/schemas'
import { payCard } from '@/server/commands'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Paga a fatura: uma transferência da conta escolhida para o cartão (o botão "Pay" do app do celular). */
export async function POST(request: NextRequest) {
  try {
    return await withSheets(async () => {
      const input = payCardSchema.parse(await request.json())
      return NextResponse.json(await payCard(input), { status: 201 })
    })
  } catch (error) {
    return errorResponse(error)
  }
}
