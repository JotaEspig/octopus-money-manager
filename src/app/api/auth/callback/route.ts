import { NextResponse, type NextRequest } from 'next/server'
import { loadEnv } from '@/lib/env'
import { oauthClient, webRedirectUri } from '@/sheets/auth'
import { readSession, writeSession } from '@/server/request'
import { connectDrive } from '@/backup/service'
import { DRIVE_STATE_PREFIX, STATE_COOKIE } from '@/server/session'
import { currentUser } from '@/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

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

  if (state.startsWith(DRIVE_STATE_PREFIX)) return connectDriveCallback(code, env.appUrl)

  try {
    const client = oauthClient(webRedirectUri())
    const { tokens } = await client.getToken(code)
    if (!tokens.refresh_token || !tokens.id_token) return fail('O Google não devolveu o acesso permanente. Tente entrar de novo.')
    const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: env.clientId })
    const email = ticket.getPayload()?.email
    const sub = ticket.getPayload()?.sub
    if (!email || !sub) return fail('Não consegui ler o e-mail da conta Google.')

    // Mesma conta entrando de novo: mantém o que a sessão já sabia.
    const previous = await readSession()
    await writeSession({
      refreshToken: tokens.refresh_token,
      email,
      sub,
      spreadsheets: previous?.email === email ? previous.spreadsheets : {},
    })
    const res = NextResponse.redirect(`${env.appUrl}/`)
    res.cookies.delete({ name: STATE_COOKIE, path: '/api/auth' })
    return res
  } catch (error) {
    console.error(error)
    return fail('Não consegui concluir o login com o Google.')
  }
}

/** Volta do "Conectar Google Drive": guarda a credencial do Drive (cifrada) e faz o primeiro backup. */
async function connectDriveCallback(code: string, appUrl: string): Promise<NextResponse> {
  const done = (query: string) => {
    const res = NextResponse.redirect(`${appUrl}/?${query}`)
    res.cookies.delete({ name: STATE_COOKIE, path: '/api/auth' })
    return res
  }
  try {
    const { tokens } = await oauthClient(webRedirectUri()).getToken(code)
    if (!tokens.scope?.split(' ').includes('https://www.googleapis.com/auth/drive.file')) {
      return done(`drive_error=${encodeURIComponent('Sem a permissão do Google Drive o backup não funciona. Tente de novo e mantenha a caixa marcada.')}`)
    }
    if (!tokens.refresh_token) return done(`drive_error=${encodeURIComponent('O Google não devolveu o acesso permanente. Tente de novo.')}`)
    const { db, userId } = await currentUser({ catchUp: false })
    await connectDrive(db, userId, tokens.refresh_token)
    return done('drive=conectado')
  } catch (error) {
    console.error(error)
    return done(`drive_error=${encodeURIComponent(`Não consegui conectar o Google Drive: ${error instanceof Error ? error.message : String(error)}`)}`)
  }
}
