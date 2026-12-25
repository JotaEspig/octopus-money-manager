import { NextResponse } from 'next/server'
import { errorResponse } from '@/lib/api'
import { withSheets } from '@/server/request'
import { getContext } from '@/server/store'
import { ensureScript } from '@/sheets/script-install'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Instala ou atualiza o Apps Script da planilha ligada (botão em "Mais"). */
export async function POST() {
  try {
    return await withSheets(async () => NextResponse.json(await ensureScript(getContext())))
  } catch (error) {
    return errorResponse(error)
  }
}
