import { NextResponse } from 'next/server'
import { errorResponse } from '@/lib/api'
import { authFor, requireSession } from '@/server/request'
import { explain } from '@/sheets/client'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Access token de curta duração para o Google Picker, que roda no navegador.
 * É a única vez que um token chega ao navegador: vale ~1 h e o refresh token
 * continua só no cookie cifrado.
 */
export async function GET() {
  try {
    const session = await requireSession()
    const { token } = await authFor(session).getAccessToken().catch((error: unknown) => {
      throw explain(error)
    })
    if (!token) throw new Error('O Google não devolveu um access token.')
    return NextResponse.json({ accessToken: token }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return errorResponse(error)
  }
}
