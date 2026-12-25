import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { errorResponse } from '@/lib/api'
import { authFor, requireSession, writeSession } from '@/server/request'
import { adoptSpreadsheet, createSpreadsheet } from '@/sheets/connect'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create'), title: z.string().trim().min(1).max(100).optional() }),
  // ID vindo do Google Picker.
  z.object({ action: z.literal('select'), id: z.string().regex(/^[A-Za-z0-9_-]{20,}$/, 'ID de planilha inválido') }),
])

/** Liga a sessão a uma planilha: cria uma nova ou adota a escolhida no seletor. */
export async function POST(request: NextRequest) {
  try {
    const session = await requireSession()
    const body = bodySchema.parse(await request.json())
    const auth = authFor(session)
    const report = body.action === 'create' ? await createSpreadsheet(auth, body.title) : await adoptSpreadsheet(auth, body.id)
    await writeSession({ ...session, spreadsheetId: report.spreadsheetId })
    return NextResponse.json(report)
  } catch (error) {
    return errorResponse(error)
  }
}

/** Desliga a planilha (volta para a tela de escolha), sem sair da conta. */
export async function DELETE() {
  try {
    const { spreadsheetId: _dropped, ...session } = await requireSession()
    await writeSession(session)
    return new NextResponse(null, { status: 204 })
  } catch (error) {
    return errorResponse(error)
  }
}
