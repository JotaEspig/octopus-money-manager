import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { SetupError, loadEnv } from '@/lib/env'
import { authFromRefreshToken } from './auth'
import { createContext, type SheetsContext } from './client'

/**
 * Credencial dos scripts de linha de comando (`npm run sheet:*`, `verify:sheet`).
 *
 * `npm run auth:login` faz o mesmo login com Google do app e grava o refresh
 * token em `secrets/oauth-token.json` (fora do git). Como o escopo é
 * `drive.file`, os scripts enxergam as mesmas planilhas que o app: as criadas
 * por ele ou escolhidas no seletor.
 */

export const CLI_TOKEN_PATH = resolve(process.cwd(), 'secrets', 'oauth-token.json')
/** Porta do servidor local que recebe o código; registre o redirect no cliente OAuth. */
export const CLI_PORT = 53682
export const CLI_REDIRECT_URI = `http://127.0.0.1:${CLI_PORT}/oauth2callback`

export interface CliToken {
  refreshToken: string
  email: string
  /** Planilha usada pelos scripts (escolhida no `auth:login`). */
  spreadsheetId?: string
}

export function readCliToken(): CliToken {
  if (!existsSync(CLI_TOKEN_PATH)) throw new SetupError('Os scripts ainda não têm login. Rode `npm run auth:login`.')
  return JSON.parse(readFileSync(CLI_TOKEN_PATH, 'utf8')) as CliToken
}

export function writeCliToken(token: CliToken): void {
  mkdirSync(dirname(CLI_TOKEN_PATH), { recursive: true })
  writeFileSync(CLI_TOKEN_PATH, JSON.stringify(token, null, 2), { mode: 0o600 })
}

/** Contexto da planilha para os scripts. `MONEY_SPREADSHEET_ID` sobrepõe a escolhida no login. */
export function cliContext(): SheetsContext {
  loadEnv()
  const token = readCliToken()
  const spreadsheetId = process.env.MONEY_SPREADSHEET_ID?.trim() || token.spreadsheetId
  if (!spreadsheetId) {
    throw new SetupError('Nenhuma planilha escolhida para os scripts. Rode `npm run auth:login -- <ID da planilha>` ou defina MONEY_SPREADSHEET_ID.')
  }
  return createContext(authFromRefreshToken(token.refreshToken), spreadsheetId)
}
