import { NextResponse, type NextRequest } from 'next/server'
import { errorResponse } from '@/lib/api'
import { withSheets } from '@/server/request'
import { updateRecurrenceSchema } from '@/lib/schemas'
import { updateRecurrence } from '@/server/commands'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Edita ou encerra uma recorrência. Devolve 409 se a linha mudou na planilha desde a leitura. */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    return await withSheets(async () => {
      const { id } = await params
      const input = updateRecurrenceSchema.parse(await request.json())
      return NextResponse.json(await updateRecurrence(id, input))
    })
  } catch (error) {
    return errorResponse(error)
  }
}
