import { NextResponse, type NextRequest } from 'next/server'
import { loadEnv } from '@/lib/env'
import { oauthClient, webRedirectUri } from '@/sheets/auth'
import { readSession, writeSession } from '@/server/request'
import { STATE_COOKIE } from '@/server/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const DRIVE_FILE = 'https://www.googleapis.com/auth/drive.file'

/**
 * Volta do Google: troca o código pelos tokens e abre a sessão. Qualquer falha
 * volta para a página inicial com `?auth_error=`, que a tela de login mostra.
 */
export async function GET(request: NextRequest) {
  const env = loadEnv()
  const fail = (message: string) => {
    const res = NextResponse.redirect(`${env.appUrl}/?auth_error=${encodeURIComponent(message)}`)
    res.cookies.delete({ name: STATE_COOKIE, path: '/api/auth' })
    return res
  }

  const params = request.nextUrl.searchParams
  if (params.get('error')) return fail(params.get('error') === 'access_denied' ? 'Login cancelado.' : `O Google recusou o login (${params.get('error')}).`)
  const code = params.get('code')
  const state = params.get('state')
  if (!code || !state || state !== request.cookies.get(STATE_COOKIE)?.value) return fail('O login expirou ou veio de outra aba. Tente de novo.')

  try {
    const client = oauthClient(webRedirectUri())
    const { tokens } = await client.getToken(code)
    // Com consentimento granular, a pessoa pode desmarcar permissões.
    if (!tokens.scope?.split(' ').includes(DRIVE_FILE)) {
      return fail('Sem a permissão de acesso às planilhas o app não funciona. Entre de novo e mantenha as caixas marcadas.')
    }
    if (!tokens.refresh_token || !tokens.id_token) return fail('O Google não devolveu o acesso permanente. Tente entrar de novo.')
    const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: env.clientId })
    const email = ticket.getPayload()?.email
    if (!email) return fail('Não consegui ler o e-mail da conta Google.')

    // Mesma conta entrando de novo: mantém a planilha que já estava escolhida.
    const previous = await readSession()
    await writeSession({
      refreshToken: tokens.refresh_token,
      email,
      ...(previous?.email === email && previous.spreadsheetId ? { spreadsheetId: previous.spreadsheetId } : {}),
    })
    const res = NextResponse.redirect(`${env.appUrl}/`)
    res.cookies.delete({ name: STATE_COOKIE, path: '/api/auth' })
    return res
  } catch (error) {
    console.error(error)
    return fail('Não consegui concluir o login com o Google.')
  }
}
