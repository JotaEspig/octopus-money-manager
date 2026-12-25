import { resolve } from 'node:path'
import { config } from 'dotenv'

/** Erro de configuração: a mensagem diz o que fazer, não só o que faltou. */
export class SetupError extends Error {
  override name = 'SetupError'
}

/**
 * Configuração do cliente OAuth do app (do DESENVOLVEDOR, não do usuário).
 * Quem usa o app não configura nada: entra com a conta Google e escolhe a planilha.
 */
export interface Env {
  clientId: string
  clientSecret: string
  /** Chave para criptografar o cookie de sessão (32+ caracteres aleatórios). */
  sessionSecret: string
  /** Origem pública do app, usada no redirect do OAuth. */
  appUrl: string
  /** Chave de API (pública) e número do projeto, exigidos pelo Google Picker. */
  pickerApiKey: string
  projectNumber: string
}

let loaded = false

function required(name: string, hint: string): string {
  const v = process.env[name]?.trim()
  if (!v) throw new SetupError(`${name} não está definido. ${hint} Veja .env.example.`)
  return v
}

export function loadEnv(root = process.cwd()): Env {
  if (!loaded) {
    // O Next já lê o .env.local; os scripts de linha de comando, não.
    config({ path: resolve(root, '.env.local'), quiet: true })
    loaded = true
  }
  const sessionSecret = required('MONEY_SESSION_SECRET', 'Gere com `openssl rand -base64 32`.')
  if (sessionSecret.length < 32) throw new SetupError('MONEY_SESSION_SECRET precisa de pelo menos 32 caracteres.')
  return {
    clientId: required('GOOGLE_CLIENT_ID', 'Crie um cliente OAuth "Aplicativo da Web" no Google Cloud.'),
    clientSecret: required('GOOGLE_CLIENT_SECRET', 'Vem junto com o GOOGLE_CLIENT_ID.'),
    sessionSecret,
    appUrl: (process.env.MONEY_APP_URL?.trim() || 'http://127.0.0.1:3000').replace(/\/$/, ''),
    pickerApiKey: process.env.GOOGLE_PICKER_API_KEY?.trim() ?? '',
    projectNumber: process.env.GOOGLE_PROJECT_NUMBER?.trim() ?? '',
  }
}
