import { NextResponse, type NextRequest } from 'next/server'
import { errorResponse } from '@/lib/api'
import { withSheets } from '@/server/request'
import { accountInputSchema } from '@/lib/schemas'
import { saveAccount } from '@/server/commands'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Edita, renomeia (reescreve os lançamentos que a citam) ou arquiva uma conta. */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    return await withSheets(async () => {
      const { id } = await params
      const input = accountInputSchema.parse(await request.json())
      return NextResponse.json(await saveAccount(input, id))
    })
  } catch (error) {
    return errorResponse(error)
  }
}
