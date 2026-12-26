import { resolveTimeZone } from '@/lib/dates'
import type { OAuth2Client } from './auth'
import { installSheet, readSchemaVersion } from './bootstrap'
import { call, createContext, type SheetsContext } from './client'
import { SPREADSHEET_LOCALE } from './schema'
import { ensureScript, type ScriptReport } from './script-install'
import { installViews } from './views-install'

/**
 * Ligar o app a uma planilha: criar uma nova ou adotar uma escolhida no Google
 * Picker. Nos dois casos a planilha sai instalada (abas, visões, Apps Script).
 */

export interface ConnectReport {
  spreadsheetId: string
  title: string
  url: string
  /** `true` se rodou o instalador (planilha nova ou ainda sem as abas do app). */
  installed: boolean
  /**
   * Falha do Apps Script não impede o uso do app: vira aviso na tela.
   * `skipped`: o app deixou de instalar de propósito (já há um script colado à mão).
   */
  script: ScriptReport | { error: string } | { skipped: string }
}

export const DEFAULT_TITLE = 'Money Manager'

async function finish(ctx: SheetsContext, title: string, installed: boolean): Promise<ConnectReport> {
  let script: ConnectReport['script']
  try {
    script = await ensureScript(ctx)
  } catch (error) {
    script = { error: error instanceof Error ? error.message : String(error) }
  }
  return { spreadsheetId: ctx.spreadsheetId, title, url: `https://docs.google.com/spreadsheets/d/${ctx.spreadsheetId}`, installed, script }
}

export async function createSpreadsheet(auth: OAuth2Client, title = DEFAULT_TITLE): Promise<ConnectReport> {
  const probe = createContext(auth, '')
  const res = await call(() =>
    probe.api.spreadsheets.create({
      requestBody: { properties: { title, locale: SPREADSHEET_LOCALE, timeZone: resolveTimeZone() } },
      fields: 'spreadsheetId',
    }),
  )
  const id = res.data.spreadsheetId
  if (!id) throw new Error('O Google não devolveu o ID da planilha criada.')
  const ctx = createContext(auth, id)
  await installSheet(ctx)
  await installViews(ctx)
  return finish(ctx, title, true)
}

/**
 * Adota uma planilha escolhida no Picker. Se ela ainda não tem as abas do app
 * (planilha vazia), instala; se já tem, só confere o script. O instalador é
 * idempotente e recusa seguir se uma aba de dados tiver cabeçalho divergente.
 */
export async function adoptSpreadsheet(auth: OAuth2Client, spreadsheetId: string): Promise<ConnectReport> {
  const ctx = createContext(auth, spreadsheetId)
  const meta = await call(() => ctx.api.spreadsheets.get({ spreadsheetId, fields: 'properties(title)' }))
  const title = meta.data.properties?.title ?? spreadsheetId
  const installed = (await readSchemaVersion(ctx)) === null
  if (installed) {
    await installSheet(ctx)
    await installViews(ctx)
  }
  return finish(ctx, title, installed)
}
