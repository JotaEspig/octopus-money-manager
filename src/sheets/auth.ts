import { google, type Auth } from 'googleapis'
import { loadEnv } from '@/lib/env'

/**
 * Permissões pedidas no login com Google.
 *
 * - `drive.file`: o app só enxerga as planilhas que ELE criou ou que o usuário
 *   escolheu no Google Picker. Escopo não sensível: não exige verificação do Google.
 * - `script.projects`: cria e atualiza o Apps Script vinculado à planilha
 *   (`src/sheets/script-install.ts`). É sensível — com o app "Em produção" e sem
 *   verificação, o Google mostra o aviso de "app não verificado" (limite de 100 usuários).
 * - `openid email`: só para mostrar com qual conta a pessoa entrou.
 */
export const SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/script.projects',
]

export type OAuth2Client = Auth.OAuth2Client

export function oauthClient(redirectUri: string): OAuth2Client {
  const env = loadEnv()
  return new google.auth.OAuth2({ clientId: env.clientId, clientSecret: env.clientSecret, redirectUri })
}

/** Para onde o Google devolve o navegador depois do login no app web. */
export function webRedirectUri(): string {
  return `${loadEnv().appUrl}/api/auth/callback`
}

/** Cliente autenticado a partir do refresh token; a biblioteca renova o access token sozinha. */
export function authFromRefreshToken(refreshToken: string): OAuth2Client {
  const client = oauthClient('')
  client.setCredentials({ refresh_token: refreshToken })
  return client
}
