import { NextResponse } from 'next/server'
import { errorResponse } from '@/lib/api'
import { clearSession, readSession } from '@/server/request'
import { authFromRefreshToken } from '@/auth/google'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Sai: revoga o acesso no Google (melhor esforço) e apaga o cookie. */
export async function POST() {
  try {
    const session = await readSession()
    if (session) await authFromRefreshToken(session.refreshToken).revokeToken(session.refreshToken).catch(() => undefined)
    await clearSession()
    return new NextResponse(null, { status: 204 })
  } catch (error) {
    return errorResponse(error)
  }
}
