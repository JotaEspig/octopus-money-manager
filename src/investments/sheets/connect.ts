import type { OAuth2Client } from '@/sheets/auth'
import { call } from '@/sheets/client'
import type { ConnectReport } from '@/sheets/connect'
import { ensureScript, SCRIPT_ID_KEY } from '@/sheets/script-install'
import { bootstrapSpreadsheet } from './bootstrap'
import { createContext, type SheetsContext } from './client'
import { readSchemaVersion } from './migrations'
import { APPS_SCRIPT_LAST_RUN } from './schema'
import { INVESTMENTS_SCRIPT, readInvestmentsConfig } from './script'

/**
 * Ligar o app à planilha de INVESTIMENTOS: criar uma nova ou adotar uma
 * escolhida no Google Picker. Espelha `src/sheets/connect.ts` (finanças).
 */

export const DEFAULT_INVESTMENTS_TITLE = 'Carteira'

/**
 * Planilha que já tem um script colado à mão (de antes do login com Google):
 * ele carimba `apps_script_last_run`, mas o app nunca gravou `script_id`.
 * Criar outro projeto vinculado duplicaria o menu "Carteira" e, se os dois
 * gatilhos fossem ativados, a atualização diária rodaria duas vezes. A API não
 * lista scripts vinculados, então a pessoa apaga o antigo e instala pelo app.
 */
export async function hasManualScript(ctx: SheetsContext): Promise<boolean> {
  const [scriptId, lastRun] = await Promise.all([readInvestmentsConfig(ctx, SCRIPT_ID_KEY), readInvestmentsConfig(ctx, APPS_SCRIPT_LAST_RUN)])
  return !scriptId && Boolean(lastRun)
}

export const MANUAL_SCRIPT_NOTICE =
  'Esta planilha já tem um Apps Script colado à mão. Para o app passar a mantê-lo atualizado: na planilha, use ' +
  'Carteira → Desativar atualização diária, apague o projeto em Extensões → Apps Script e depois clique em ' +
  '"Instalar script" na tela Planilha dos investimentos.'

async function finish(ctx: SheetsContext, title: string, installed: boolean): Promise<ConnectReport> {
  let script: ConnectReport['script']
  try {
    script = (await hasManualScript(ctx)) ? { skipped: MANUAL_SCRIPT_NOTICE } : await ensureScript(ctx, {}, INVESTMENTS_SCRIPT)
  } catch (error) {
    script = { error: error instanceof Error ? error.message : String(error) }
  }
  return { spreadsheetId: ctx.spreadsheetId, title, url: `https://docs.google.com/spreadsheets/d/${ctx.spreadsheetId}`, installed, script }
}

export async function createInvestmentsSpreadsheet(auth: OAuth2Client, title = DEFAULT_INVESTMENTS_TITLE): Promise<ConnectReport> {
  const probe = createContext(auth, '')
  // Locale e fuso ficam com o instalador, que já confere e corrige os dois.
  const res = await call(() => probe.api.spreadsheets.create({ requestBody: { properties: { title } }, fields: 'spreadsheetId' }))
  const id = res.data.spreadsheetId
  if (!id) throw new Error('O Google não devolveu o ID da planilha criada.')
  const ctx = createContext(auth, id)
  await bootstrapSpreadsheet(ctx)
  return finish(ctx, title, true)
}

/**
 * Adota uma planilha escolhida no Picker. Sem as abas do app (vazia), instala;
 * já instalada, não mexe na estrutura — reinstalar e migrar ficam na tela
 * Planilha, onde a pessoa vê o diagnóstico antes.
 */
export async function adoptInvestmentsSpreadsheet(auth: OAuth2Client, spreadsheetId: string): Promise<ConnectReport> {
  const ctx = createContext(auth, spreadsheetId)
  const meta = await call(() => ctx.api.spreadsheets.get({ spreadsheetId, fields: 'properties(title)' }))
  const title = meta.data.properties?.title ?? spreadsheetId
  const installed = (await readSchemaVersion(ctx)) === null
  if (installed) await bootstrapSpreadsheet(ctx)
  return finish(ctx, title, installed)
}
