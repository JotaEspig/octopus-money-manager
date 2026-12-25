import { NextResponse, type NextRequest } from 'next/server'
import { errorResponse } from '@/lib/api'
import { withSheets } from '@/server/request'
import { updateTransactionSchema } from '@/lib/schemas'
import { deleteTransaction, updateTransaction } from '@/server/commands'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Context = { params: Promise<{ id: string }> }

/** Edita UM lançamento. Devolve 409 se a linha mudou na planilha desde a leitura. */
export async function PUT(request: NextRequest, { params }: Context) {
  try {
    return await withSheets(async () => {
      const { id } = await params
      const input = updateTransactionSchema.parse(await request.json())
      return NextResponse.json(await updateTransaction(id, input))
    })
  } catch (error) {
    return errorResponse(error)
  }
}

/** Exclusão lógica (a linha fica na planilha, marcada). `?expected=` é o carimbo lido. */
export async function DELETE(request: NextRequest, { params }: Context) {
  try {
    return await withSheets(async () => {
      const { id } = await params
      await deleteTransaction(id, request.nextUrl.searchParams.get('expected') ?? '')
      return new NextResponse(null, { status: 204 })
    })
  } catch (error) {
    return errorResponse(error)
  }
}
