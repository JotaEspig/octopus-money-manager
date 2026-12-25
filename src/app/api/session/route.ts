import { NextResponse } from 'next/server'
import { errorResponse } from '@/lib/api'
import { loadEnv } from '@/lib/env'
import { requireSession } from '@/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Quem entrou, qual planilha está ligada a cada módulo e a configuração (pública) do Google Picker. */
export async function GET() {
  try {
    const session = await requireSession()
    const env = loadEnv()
    return NextResponse.json({
      email: session.email,
      spreadsheets: session.spreadsheets,
      picker: env.pickerApiKey && env.projectNumber ? { apiKey: env.pickerApiKey, appId: env.projectNumber } : null,
    })
  } catch (error) {
    return errorResponse(error)
  }
}
