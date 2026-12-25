import { NextResponse } from 'next/server'
import { bootstrapSpreadsheet } from '@/investments/sheets/bootstrap'
import { diagnose } from '@/investments/sheets/diagnose'
import { errorResponse } from '@/investments/lib/api'
import { investmentsSheets } from '@/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Estado da planilha de investimentos: o que já está pronto e o que falta. */
export async function GET() {
  try {
    return NextResponse.json(await diagnose(await investmentsSheets()))
  } catch (error) {
    return errorResponse(error)
  }
}

/** Instala/atualiza a estrutura da planilha. Idempotente — pode rodar de novo. */
export async function POST() {
  try {
    return NextResponse.json(await bootstrapSpreadsheet(await investmentsSheets()))
  } catch (error) {
    return errorResponse(error)
  }
}
