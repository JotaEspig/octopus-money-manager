import { NextResponse } from 'next/server'
import { errorResponse } from '@/investments/lib/api'
import { INVESTMENTS_SCRIPT } from '@/investments/sheets/script'
import { investmentsSheets } from '@/server/request'
import { ensureScript } from '@/sheets/script-install'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Instala ou atualiza o Apps Script da planilha de investimentos (botão da
 * tela Planilha). Não recusa quando há script colado à mão: o botão só aparece
 * depois do aviso para apagar o antigo, e a pessoa confirma.
 */
export async function POST() {
  try {
    return NextResponse.json(await ensureScript(await investmentsSheets(), {}, INVESTMENTS_SCRIPT))
  } catch (error) {
    return errorResponse(error)
  }
}
