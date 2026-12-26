import { NextResponse, type NextRequest } from 'next/server'
import { errorResponse } from '@/lib/api'
import { withData } from '@/server/request'
import { getData, toAppData } from '@/server/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Snapshot das finanças para a interface (`?fresh=1` é aceito por
 * compatibilidade: a leitura é sempre do banco).
 */
export async function GET(request: NextRequest) {
  try {
    return await withData(async () => {
      const fresh = request.nextUrl.searchParams.get('fresh') === '1'
      return NextResponse.json(toAppData(await getData({ fresh })))
    })
  } catch (error) {
    return errorResponse(error)
  }
}
