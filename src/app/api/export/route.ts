import { NextResponse } from 'next/server'
import { errorResponse } from '@/lib/api'
import { localDate } from '@/lib/dates'
import { toExchange } from '@/exchange/convert'
import { withSheets } from '@/server/request'
import { getData } from '@/server/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Baixa tudo o que a planilha tem (contas, categorias, lançamentos e
 * recorrências) no formato de troca JSON. Lê a planilha de novo, sem cache.
 * Linhas com erro na planilha NÃO entram (aparecem em Mais → Linhas com problema).
 */
export async function GET() {
  try {
    return await withSheets(async () => {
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
