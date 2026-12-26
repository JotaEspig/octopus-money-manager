import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { readSpreadsheets, type Spreadsheets } from '@/lib/modules'

/**
 * Sessão do usuário num cookie `httpOnly` CRIPTOGRAFADO (AES-256-GCM).
 *
 * Não há banco: o refresh token do Google vive só no navegador de quem entrou,
 * cifrado com `MONEY_SESSION_SECRET`. Assim o mesmo servidor atende várias
 * pessoas (e pode ser hospedado) sem guardar segredo de ninguém em disco.
 * O GCM autentica: cookie adulterado é rejeitado, não decifrado errado.
 */

export interface Session {
  /** Refresh token do Google (offline access). */
  refreshToken: string
  email: string
  /** `sub` do Google — a identidade no banco. Ausente em cookies anteriores ao banco (resolvido no primeiro acesso). */
  sub?: string
  /** Planilha de cada módulo (finanças, investimentos); cada uma ausente até a pessoa escolher ou criar. */
  spreadsheets: Spreadsheets
}

export const SESSION_COOKIE = 'mm_session'
/** Cookie de curta duração do `state` do OAuth (contra CSRF no callback). */
export const STATE_COOKIE = 'mm_oauth_state'
/** `state` do "Conectar Google Drive": o callback do login separa os dois fluxos por este prefixo. */
export const DRIVE_STATE_PREFIX = 'drive.'
export const SESSION_MAX_AGE = 60 * 60 * 24 * 180

const VERSION = 'v1'

function key(secret: string): Buffer {
  return createHash('sha256').update(secret).digest()
}

/** Cifra um texto com AES-256-GCM (autenticado). Usado no cookie e no token do Drive guardado no banco. */
export function sealText(text: string, secret: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key(secret), iv)
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
  return [VERSION, iv.toString('base64url'), body.toString('base64url'), cipher.getAuthTag().toString('base64url')].join('.')
}

/** `null` se adulterado, de outra versão ou cifrado com outro segredo. */
export function openText(sealed: string | null | undefined, secret: string): string | null {
  if (!sealed) return null
  const [version, iv, body, tag] = sealed.split('.')
  if (version !== VERSION || !iv || !body || !tag) return null
  try {
    const decipher = createDecipheriv('aes-256-gcm', key(secret), Buffer.from(iv, 'base64url'))
    decipher.setAuthTag(Buffer.from(tag, 'base64url'))
    return Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8')
  } catch {
    return null
  }
}

export function sealSession(session: Session, secret: string): string {
  return sealText(JSON.stringify(session), secret)
}

/** `null` para cookie ausente, de outra versão, adulterado ou cifrado com outro segredo. */
export function openSession(sealed: string | undefined, secret: string): Session | null {
  const json = openText(sealed, secret)
  if (!json) return null
  try {
    const s = JSON.parse(json) as { refreshToken?: unknown; email?: unknown; sub?: unknown; spreadsheets?: unknown; spreadsheetId?: unknown }
    if (typeof s.refreshToken !== 'string' || typeof s.email !== 'string') return null
    // Cookie de antes da Visão geral tem `spreadsheetId` solto: é a de finanças.
    return { refreshToken: s.refreshToken, email: s.email, ...(typeof s.sub === 'string' ? { sub: s.sub } : {}), spreadsheets: readSpreadsheets(s) }
  } catch {
    return null
  }
}
