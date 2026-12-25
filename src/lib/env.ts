import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { config } from 'dotenv'

/** Erro de configuração: a mensagem diz o que fazer, não só o que faltou. */
export class SetupError extends Error {
  override name = 'SetupError'
}

export interface Env {
  spreadsheetId: string
  serviceAccountPath: string
}

let loaded = false

export function loadEnv(root = process.cwd()): Env {
  if (!loaded) {
    config({ path: resolve(root, '.env.local'), quiet: true })
    loaded = true
  }
  const spreadsheetId = process.env.MONEY_SPREADSHEET_ID?.trim()
  if (!spreadsheetId) {
    throw new SetupError('MONEY_SPREADSHEET_ID não está definido. Copie .env.example para .env.local e preencha o ID da planilha.')
  }
  const serviceAccountPath = resolve(root, process.env.MONEY_SERVICE_ACCOUNT_PATH?.trim() || './secrets/service-account.json')
  // O caminho é configurado pelo usuário (fora do projeto): não deve entrar no rastreamento de arquivos do build.
  if (!existsSync(/*turbopackIgnore: true*/ serviceAccountPath)) {
    throw new SetupError(`Chave da service account não encontrada em ${serviceAccountPath}. Coloque o JSON em ./secrets/service-account.json.`)
  }
  return { spreadsheetId, serviceAccountPath }
}
