import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { adoptInvestmentsSpreadsheet, createInvestmentsSpreadsheet } from '@/investments/sheets/connect'
import { errorResponse } from '@/lib/api'
import { MODULES } from '@/lib/modules'
import { authFor, requireSession, writeSession } from '@/server/request'
import { adoptSpreadsheet, createSpreadsheet } from '@/sheets/connect'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const moduleSchema = z.enum(MODULES).default('finance')

const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create'), module: moduleSchema, title: z.string().trim().min(1).max(100).optional() }),
  // ID vindo do Google Picker.
  z.object({ action: z.literal('select'), module: moduleSchema, id: z.string().regex(/^[A-Za-z0-9_-]{20,}$/, 'ID de planilha inválido') }),
])

/** Liga um módulo (finanças ou investimentos) a uma planilha: cria uma nova ou adota a escolhida no seletor. */
export async function POST(request: NextRequest) {
  try {
    const session = await requireSession()
    const body = bodySchema.parse(await request.json())
    const auth = authFor(session)
    const report =
      body.module === 'finance'
        ? body.action === 'create'
          ? await createSpreadsheet(auth, body.title)
          : await adoptSpreadsheet(auth, body.id)
        : body.action === 'create'
          ? await createInvestmentsSpreadsheet(auth, body.title)
          : await adoptInvestmentsSpreadsheet(auth, body.id)
    await writeSession({ ...session, spreadsheets: { ...session.spreadsheets, [body.module]: report.spreadsheetId } })
    return NextResponse.json(report)
  } catch (error) {
    return errorResponse(error)
  }
}

/** Desliga a planilha de um módulo (`?module=`), sem sair da conta. */
export async function DELETE(request: NextRequest) {
  try {
    const module = moduleSchema.parse(request.nextUrl.searchParams.get('module') ?? undefined)
    const session = await requireSession()
    const { [module]: _dropped, ...spreadsheets } = session.spreadsheets
    await writeSession({ ...session, spreadsheets })
    return new NextResponse(null, { status: 204 })
  } catch (error) {
    return errorResponse(error)
  }
}
