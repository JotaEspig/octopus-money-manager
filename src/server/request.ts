import { createHash } from 'node:crypto'
import { cookies } from 'next/headers'
import { loadEnv } from '@/lib/env'
import { AuthRequiredError, NoSpreadsheetError } from '@/lib/errors'
import { MODULE_LABELS, type Module } from '@/lib/modules'
import { authFromRefreshToken, type OAuth2Client } from '@/sheets/auth'
import { createContext, type SheetsContext } from '@/sheets/client'
import type { Db } from '@/db/client'
import { ensureUser } from '@/db/finance'
import { getDb } from '@/db/instance'
import { backupOnAccess } from '@/backup/service'
import { ensureCaughtUp } from './catch-up'
import { googleIdentity } from './identity'
import { SESSION_COOKIE, SESSION_MAX_AGE, openSession, sealSession, type Session } from './session'
import { runInScope } from './store'

/**
 * Ponte entre a requisição HTTP e os dados: lê o cookie de sessão, descobre
 * quem é a pessoa (`sub` do Google) e roda o handler com o banco no escopo.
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

/** Contexto da planilha de um módulo (só o importador e scripts da época da planilha usam). */
export function sheetsFor(session: Session, module: Module): SheetsContext {
  const id = session.spreadsheets[module]
  if (!id) throw new NoSpreadsheetError(`Escolha ou crie a planilha de ${MODULE_LABELS[module]}.`, module)
  return createContext(authFor(session), id)
}

export interface CurrentUser {
  db: Db
  userId: string
  email: string
  session: Session
}

const known = new Set<string>()

/**
 * Quem está pedindo, com o banco pronto e o dia em dia: na primeira requisição
 * do dia roda a recuperação (`ensureCaughtUp`) — recorrências, cotações e
 * histórico — antes de responder.
 */
export async function currentUser(options: { catchUp?: boolean } = {}): Promise<CurrentUser> {
  let session = await requireSession()
  if (!session.sub) {
    // Cookie de antes do banco: descobre o `sub` uma vez e grava no cookie.
    const { sub } = await googleIdentity(authFor(session))
    session = { ...session, sub }
    await writeSession(session).catch(() => undefined)
  }
  const userId = session.sub!
  const db = await getDb()
  if (!known.has(userId)) {
    await ensureUser(db, { id: userId, email: session.email })
    known.add(userId)
  }
  if (options.catchUp !== false) {
    await ensureCaughtUp(db, userId)
    backupOnEntry(db, userId)
  }
  return { db, userId, email: session.email, session }
}

const backedUpOn = new Map<string, string>()

/** Backup no Drive ao entrar (no máximo um por dia): em segundo plano, nunca atrasa a resposta. */
function backupOnEntry(db: Db, userId: string): void {
  const day = new Date().toISOString().slice(0, 10)
  if (backedUpOn.get(userId) === day) return
  backedUpOn.set(userId, day)
  void backupOnAccess(db, userId)
}

/** Roda `fn` no escopo do usuário da requisição (finanças: `commands.ts`, `getData`). */
export async function withData<T>(fn: () => Promise<T>): Promise<T> {
  const { db, userId } = await currentUser()
  return runInScope({ db, userId }, fn)
}
