import { google, type Auth } from 'googleapis'
import { loadEnv } from '@/lib/env'

/**
 * Permissões pedidas no LOGIN: só `openid email` — quem é a pessoa. O Google
 * Drive (backup) é opcional e pedido à parte, por autorização incremental
 * (`DRIVE_SCOPES`, no "Conectar Google Drive").
 */
export const SCOPES = ['openid', 'email']

/** "Conectar Google Drive": só os arquivos que o app criar (não sensível). */
export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file']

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
