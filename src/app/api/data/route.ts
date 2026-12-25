import { NextResponse, type NextRequest } from 'next/server'
import { errorResponse } from '@/lib/api'
import { withSheets } from '@/server/request'
import { getData, toAppData } from '@/server/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Snapshot da planilha para a interface. `?fresh=1` ignora o cache (botão de
 * atualizar, ou depois de editar a planilha à mão).
 */
export async function GET(request: NextRequest) {
  try {
    return await withSheets(async () => {
      const fresh = request.nextUrl.searchParams.get('fresh') === '1'
      return NextResponse.json(toAppData(await getData({ fresh })))
    })
  } catch (error) {
    return errorResponse(error)
  }
}
