import { NextResponse } from 'next/server'
import { EXCHANGE_SCHEMA_FILE, exchangeJsonSchema } from '@/exchange/format'

export const runtime = 'nodejs'

/**
 * JSON Schema do formato de troca, para quem quer gerar o próprio arquivo de
 * importação. Público: não contém dado de ninguém.
 */
export function GET() {
  return new NextResponse(JSON.stringify(exchangeJsonSchema(), null, 2), {
    headers: {
      'Content-Type': 'application/schema+json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${EXCHANGE_SCHEMA_FILE}"`,
    },
  })
}
