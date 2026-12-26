import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { SetupError, loadEnv } from '@/lib/env'
import { MODULE_LABELS, readSpreadsheets, type Module, type Spreadsheets } from '@/lib/modules'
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
  /** Planilha de cada módulo usada pelos scripts e MCPs (escolhidas no `auth:login`). */
  spreadsheets: Spreadsheets
}

export function readCliToken(): CliToken {
  if (!existsSync(CLI_TOKEN_PATH)) throw new SetupError('Os scripts ainda não têm login. Rode `npm run auth:login`.')
  const raw = JSON.parse(readFileSync(CLI_TOKEN_PATH, 'utf8')) as { refreshToken: string; email: string; spreadsheetId?: unknown; spreadsheets?: unknown }
  // Token de antes da Visão geral tem `spreadsheetId` solto: é a de finanças.
  return { refreshToken: raw.refreshToken, email: raw.email, spreadsheets: readSpreadsheets(raw) }
}

export function writeCliToken(token: CliToken): void {
  mkdirSync(dirname(CLI_TOKEN_PATH), { recursive: true })
  writeFileSync(CLI_TOKEN_PATH, JSON.stringify(token, null, 2), { mode: 0o600 })
}

/** Variável de ambiente que sobrepõe, nos scripts, a planilha escolhida no login. */
export const SPREADSHEET_ENV: Record<Module, string> = {
  finance: 'MONEY_SPREADSHEET_ID',
  investments: 'INVESTMENTS_SPREADSHEET_ID',
}

/** Flag do `auth:login` que escolhe a planilha de cada módulo. */
export const LOGIN_FLAG: Record<Module, string> = {
  finance: '--financas',
  investments: '--investimentos',
}

/** Contexto da planilha de um módulo para os scripts e MCPs. A variável de ambiente sobrepõe a escolhida no login. */
export function cliContext(module: Module = 'finance'): SheetsContext {
  loadEnv()
  const token = readCliToken()
  const spreadsheetId = process.env[SPREADSHEET_ENV[module]]?.trim() || token.spreadsheets[module]
  if (!spreadsheetId) {
    throw new SetupError(
      `Nenhuma planilha de ${MODULE_LABELS[module]} escolhida para os scripts. Rode \`npm run auth:login -- ${LOGIN_FLAG[module]} <ID da planilha>\` ou defina ${SPREADSHEET_ENV[module]}.`,
    )
  }
  return createContext(authFromRefreshToken(token.refreshToken), spreadsheetId)
}
