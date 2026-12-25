import { NextResponse, type NextRequest } from 'next/server'
import { errorResponse } from '@/lib/api'
import { withSheets } from '@/server/request'
import { categoryInputSchema } from '@/lib/schemas'
import { saveCategory } from '@/server/commands'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Cria uma categoria ou subcategoria. */
export async function POST(request: NextRequest) {
  try {
    return await withSheets(async () => {
      const input = categoryInputSchema.parse(await request.json())
      return NextResponse.json(await saveCategory(input, null), { status: 201 })
    })
  } catch (error) {
    return errorResponse(error)
  }
}
