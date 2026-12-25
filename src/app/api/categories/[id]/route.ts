import { NextResponse, type NextRequest } from 'next/server'
import { errorResponse } from '@/lib/api'
import { withSheets } from '@/server/request'
import { categoryInputSchema } from '@/lib/schemas'
import { saveCategory } from '@/server/commands'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Edita, renomeia, move de categoria-mãe (reescrevendo os lançamentos) ou arquiva. */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    return await withSheets(async () => {
      const { id } = await params
      const input = categoryInputSchema.parse(await request.json())
      return NextResponse.json(await saveCategory(input, id))
    })
  } catch (error) {
    return errorResponse(error)
  }
}
