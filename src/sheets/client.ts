import { readFileSync } from 'node:fs'
import { google, type sheets_v4 } from 'googleapis'
import { SetupError, loadEnv } from '@/lib/env'

export type SheetsApi = sheets_v4.Sheets

export interface SheetsContext {
  api: SheetsApi
  spreadsheetId: string
}

export function createContext(): SheetsContext {
  const env = loadEnv()
  const key = JSON.parse(readFileSync(/*turbopackIgnore: true*/ env.serviceAccountPath, 'utf8')) as { client_email: string; private_key: string }
  const auth = new google.auth.JWT({
    email: key.client_email,
    key: key.private_key,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  })
  return { api: google.sheets({ version: 'v4', auth }), spreadsheetId: env.spreadsheetId }
}

/**
 * Traduz o erro da API em algo acionável. O caso mais comum de quem está
 * começando é esquecer de compartilhar a planilha com a service account.
 */
export function explain(error: unknown): Error {
  const e = error as { code?: number; status?: number; message?: string }
  const status = e.code ?? e.status
  if (status === 403 || status === 404) {
    return new SetupError(
      'A service account não consegue abrir a planilha. Confira o MONEY_SPREADSHEET_ID e se a planilha foi compartilhada como Editor com o e-mail (client_email) da chave.',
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
