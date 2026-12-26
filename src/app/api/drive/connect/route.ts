import { randomBytes } from 'node:crypto'
import { NextResponse } from 'next/server'
import { errorResponse } from '@/lib/api'
import { requireSession } from '@/server/request'
import { DRIVE_STATE_PREFIX, STATE_COOKIE } from '@/server/session'
import { DRIVE_SCOPES, oauthClient, webRedirectUri } from '@/sheets/auth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * "Conectar Google Drive": autorização INCREMENTAL só do `drive.file` (o app
 * vê apenas o que ele criar). Volta pelo mesmo callback do login, que separa
 * pelo prefixo do `state`.
 */
export async function GET() {
  try {
    const session = await requireSession()
    const state = `${DRIVE_STATE_PREFIX}${randomBytes(16).toString('base64url')}`
    const url = oauthClient(webRedirectUri()).generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: true,
      login_hint: session.email,
      scope: DRIVE_SCOPES,
      state,
    })
    const res = NextResponse.redirect(url)
    res.cookies.set(STATE_COOKIE, state, { httpOnly: true, sameSite: 'lax', path: '/api/auth', maxAge: 600 })
    return res
  } catch (error) {
    return errorResponse(error)
  }
}
