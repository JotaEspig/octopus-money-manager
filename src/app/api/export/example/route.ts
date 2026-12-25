import { NextResponse } from 'next/server'
import example from '../../../../../docs/exchange.example.json'

export const runtime = 'nodejs'

/** Arquivo de exemplo do formato de troca (o mesmo de docs/, conferido por teste). */
export function GET() {
  return new NextResponse(JSON.stringify(example, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="money-manager-exemplo.json"',
    },
  })
}
