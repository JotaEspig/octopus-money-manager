import { createHash } from 'node:crypto'
import { cookies } from 'next/headers'
import { loadEnv } from '@/lib/env'
import { AuthRequiredError, NoSpreadsheetError } from '@/lib/errors'
import { authFromRefreshToken, type OAuth2Client } from '@/sheets/auth'
import { createContext } from '@/sheets/client'
import { SESSION_COOKIE, SESSION_MAX_AGE, openSession, sealSession, type Session } from './session'
import { runInScope } from './store'

/**
 * Ponte entre a requisição HTTP e o acesso à planilha: lê o cookie de sessão,
 * monta a credencial do usuário e roda o handler com ela no escopo.
 */

export async function readSession(): Promise<Session | null> {
  const env = loadEnv()
  return openSession((await cookies()).get(SESSION_COOKIE)?.value, env.sessionSecret)
}

export async function writeSession(session: Session): Promise<void> {
  const env = loadEnv()
  ;(await cookies()).set(SESSION_COOKIE, sealSession(session, env.sessionSecret), {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.appUrl.startsWith('https://'),
    path: '/',
    maxAge: SESSION_MAX_AGE,
  })
}

export async function clearSession(): Promise<void> {
  ;(await cookies()).delete(SESSION_COOKIE)
}

export async function requireSession(): Promise<Session> {
  const session = await readSession()
  if (!session) throw new AuthRequiredError('Entre com sua conta Google para continuar.')
  return session
}

/**
 * Um cliente OAuth por refresh token, reaproveitado entre requisições para não
 * pedir access token novo a cada clique (ele vale ~1 h e a biblioteca renova).
 */
const g = globalThis as typeof globalThis & { __moneyAuth?: Map<string, OAuth2Client> }
const clients = (g.__moneyAuth ??= new Map())

function tokenKey(refreshToken: string): string {
  return createHash('sha256').update(refreshToken).digest('hex')
}

export function authFor(session: Session): OAuth2Client {
  const key = tokenKey(session.refreshToken)
  let client = clients.get(key)
  if (!client) clients.set(key, (client = authFromRefreshToken(session.refreshToken)))
  return client
}

/** Roda `fn` com o contexto da planilha escolhida pelo usuário da requisição. */
export async function withSheets<T>(fn: () => Promise<T>): Promise<T> {
  const session = await requireSession()
  if (!session.spreadsheetId) throw new NoSpreadsheetError('Escolha ou crie a planilha que o app vai usar.')
  return runInScope({ ctx: createContext(authFor(session), session.spreadsheetId), cacheKey: `${session.email}:${session.spreadsheetId}` }, fn)
}
