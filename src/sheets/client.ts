import { google, type sheets_v4 } from 'googleapis'
import { SetupError } from '@/lib/env'
import { AuthRequiredError } from '@/lib/errors'
import type { OAuth2Client } from './auth'

export type SheetsApi = sheets_v4.Sheets

export interface SheetsContext {
  api: SheetsApi
  spreadsheetId: string
  /** Credencial do usuário, reaproveitada para Drive e Apps Script. */
  auth: OAuth2Client
}

/** Contexto para UMA planilha, com a credencial de quem entrou com Google. */
export function createContext(auth: OAuth2Client, spreadsheetId: string): SheetsContext {
  return { api: google.sheets({ version: 'v4', auth }), spreadsheetId, auth }
}

/**
 * Traduz o erro da API em algo acionável. Com `drive.file`, 403/404 quase sempre
 * é planilha que não foi criada pelo app nem escolhida no seletor.
 */
export function explain(error: unknown): Error {
  const e = error as { code?: number; status?: number; message?: string }
  const status = e.code ?? e.status
  // Refresh token revogado (a pessoa tirou o acesso na conta Google) ou expirado.
  if (status === 401 || /invalid_grant/.test(e.message ?? '')) {
    return new AuthRequiredError('O acesso à sua conta Google expirou ou foi revogado. Entre de novo.')
  }
  if (status === 403 || status === 404) {
    return new SetupError(
      'O app não tem acesso a esta planilha. Escolha-a de novo em "Trocar planilha" (o Google só libera as planilhas criadas pelo app ou escolhidas no seletor).',
    )
  }
  return error instanceof Error ? error : new Error(String(error))
}

/**
 * Chama a API com repetição em 429/5xx (cota por minuto). Backoff exponencial
 * com teto — uso pessoal quase nunca chega aqui, mas importação em lote pode.
 */
export async function call<T>(fn: () => Promise<T>, attempts = 5): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn()
    } catch (error) {
      const status = (error as { code?: number; status?: number }).code ?? (error as { status?: number }).status
      const retryable = status === 429 || (typeof status === 'number' && status >= 500)
      if (!retryable || i >= attempts - 1) throw explain(error)
      await new Promise((r) => setTimeout(r, Math.min(2 ** i * 1000, 16_000)))
    }
  }
}

/** Lê um intervalo sem formatação: data volta como serial, booleano como booleano. */
export async function readValues(ctx: SheetsContext, range: string): Promise<unknown[][]> {
  const res = await call(() =>
    ctx.api.spreadsheets.values.get({ spreadsheetId: ctx.spreadsheetId, range, valueRenderOption: 'UNFORMATTED_VALUE' }),
  )
  return (res.data.values ?? []) as unknown[][]
}
