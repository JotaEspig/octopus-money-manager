import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { SetupError } from '@/lib/env'

/**
 * Login com Google para ferramentas de linha de comando (hoje, o
 * `npm run ui:snapshot`, que monta a sessão a partir dele). `npm run auth:login`
 * grava o refresh token em `secrets/oauth-token.json` (fora do git).
 *
 * Os MCPs NÃO usam isto: eles abrem o banco local direto.
 */

export const CLI_TOKEN_PATH = resolve(process.cwd(), 'secrets', 'oauth-token.json')
/** Porta do servidor local que recebe o código; registre o redirect no cliente OAuth. */
export const CLI_PORT = 53682
export const CLI_REDIRECT_URI = `http://127.0.0.1:${CLI_PORT}/oauth2callback`

export interface CliToken {
  refreshToken: string
  email: string
  sub?: string
}

export function readCliToken(): CliToken {
  if (!existsSync(CLI_TOKEN_PATH)) throw new SetupError('Sem login na linha de comando. Rode `npm run auth:login`.')
  const raw = JSON.parse(readFileSync(CLI_TOKEN_PATH, 'utf8')) as Partial<CliToken>
  if (!raw.refreshToken || !raw.email) throw new SetupError('secrets/oauth-token.json está incompleto. Rode `npm run auth:login` de novo.')
  return { refreshToken: raw.refreshToken, email: raw.email, ...(raw.sub ? { sub: raw.sub } : {}) }
}

export function writeCliToken(token: CliToken): void {
  mkdirSync(dirname(CLI_TOKEN_PATH), { recursive: true })
  writeFileSync(CLI_TOKEN_PATH, JSON.stringify(token, null, 2), { mode: 0o600 })
}
