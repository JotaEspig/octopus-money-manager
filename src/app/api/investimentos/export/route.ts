import { NextResponse, type NextRequest } from 'next/server'
import { EXPORT_FORMAT, EXPORT_FORMAT_VERSION, exportTables, safeFilename, toCsv } from '@/investments/data/tables'
import { errorResponse } from '@/investments/lib/api'
import { today } from '@/investments/lib/dates'
import { currentUser } from '@/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Exportação dos investimentos.
 *
 *   GET ?format=json (padrão)        → todas as tabelas num JSON
 *   GET ?format=csv&sheet=<tabela>   → uma tabela em CSV
 *   GET ?format=list                 → nomes das tabelas, para o seletor
 *
 * CSV é por tabela porque um CSV não comporta várias sem virar formato inventado.
 */
export async function GET(request: NextRequest) {
  try {
    const format = request.nextUrl.searchParams.get('format') ?? 'json'
    const requested = request.nextUrl.searchParams.get('sheet')
    const { db, userId } = await currentUser()
    const stamp = today()
    const tables = await exportTables(db, userId, stamp)

    if (format === 'list') return NextResponse.json({ sheets: tables.map((t) => t.title) })
    if (format === 'csv') {
      const table = tables.find((t) => t.title === requested)
      if (!table) return NextResponse.json({ error: `Tabela "${requested ?? ''}" não existe.`, available: tables.map((t) => t.title) }, { status: 404 })
      return new NextResponse(toCsv(table), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="carteira-${safeFilename(table.title)}-${stamp}.csv"`,
        },
      })
    }
    if (format !== 'json') return NextResponse.json({ error: `Formato "${format}" não existe. Use json, csv ou list.` }, { status: 400 })

    const body = { format: EXPORT_FORMAT, version: EXPORT_FORMAT_VERSION, exportedAt: new Date().toISOString(), tables }
    return new NextResponse(JSON.stringify(body, null, 2), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="carteira-${stamp}.json"`,
      },
    })
  } catch (error) {
    return errorResponse(error)
  }
}
