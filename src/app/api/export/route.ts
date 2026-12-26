import { NextResponse } from 'next/server'
import { errorResponse } from '@/lib/api'
import { localDate } from '@/lib/dates'
import { toExchange } from '@/exchange/convert'
import { withData } from '@/server/request'
import { getData } from '@/server/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Baixa as finanças (contas, categorias, lançamentos e recorrências) no
 * formato de troca JSON.
 */
export async function GET() {
  try {
    return await withData(async () => {
      const doc = toExchange(await getData({ fresh: true }))
      return new NextResponse(JSON.stringify(doc, null, 2), {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': `attachment; filename="money-manager-${localDate(Date.now())}.json"`,
          'Cache-Control': 'no-store',
        },
      })
    })
  } catch (error) {
    return errorResponse(error)
  }
}
