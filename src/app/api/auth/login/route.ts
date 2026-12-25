import { randomBytes } from 'node:crypto'
import { NextResponse } from 'next/server'
import { errorResponse } from '@/lib/api'
import { SCOPES, oauthClient, webRedirectUri } from '@/sheets/auth'
import { STATE_COOKIE } from '@/server/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Manda o navegador para a tela de consentimento do Google. */
export async function GET() {
  try {
    const state = randomBytes(16).toString('base64url')
    const url = oauthClient(webRedirectUri()).generateAuthUrl({
      access_type: 'offline',
      // `consent` garante que o Google devolva o refresh token também em logins seguintes.
      prompt: 'consent select_account',
      include_granted_scopes: true,
      scope: SCOPES,
      state,
    })
    const res = NextResponse.redirect(url)
    res.cookies.set(STATE_COOKIE, state, { httpOnly: true, sameSite: 'lax', path: '/api/auth', maxAge: 600 })
    return res
  } catch (error) {
    return errorResponse(error)
  }
}
