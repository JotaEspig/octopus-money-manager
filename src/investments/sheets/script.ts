import { call } from '@/sheets/client'
import type { ScriptTarget } from '@/sheets/script-install'
import type { SheetsContext } from './client'
import { SHEET, ref } from './schema'

/**
 * O Apps Script da planilha de investimentos (`apps-script/investments/Code.gs`),
 * instalado pelo app como o de finanças — ver `src/sheets/script-install.ts`.
 *
 * `script_id` e `script_hash` vivem em `Config`, achados pelo NOME da chave.
 * Ficam sempre DEPOIS das chaves de `CONFIG_ROWS`, porque o app só instala o
 * script depois do instalador: as linhas fixas (`CONFIG_FX_ROW`,
 * `CONFIG_PRIVACY_ROW`) não se movem.
 */

async function configRows(ctx: SheetsContext): Promise<unknown[][]> {
  const res = await call(() => ctx.api.spreadsheets.values.get({ spreadsheetId: ctx.spreadsheetId, range: ref(SHEET.config, 'A2:B') }))
  return (res.data.values ?? []) as unknown[][]
}

export async function readInvestmentsConfig(ctx: SheetsContext, key: string): Promise<string | null> {
  try {
    const row = (await configRows(ctx)).find((r) => String(r[0] ?? '').trim() === key)
    return row?.[1] === undefined || row[1] === '' ? null : String(row[1])
  } catch (error) {
    // 400 = a aba Config ainda não existe (planilha não instalada).
    if ((error as { code?: number }).code === 400) return null
    throw error
  }
}

/** Grava (ou atualiza) uma chave; chave nova vai para a primeira linha depois da última ocupada. */
export async function writeInvestmentsConfig(ctx: SheetsContext, key: string, value: string, description: string): Promise<void> {
  const rows = await configRows(ctx)
  const found = rows.findIndex((r) => String(r[0] ?? '').trim() === key)
  const row = 2 + (found >= 0 ? found : rows.length)
  await call(() =>
    ctx.api.spreadsheets.values.update({
      spreadsheetId: ctx.spreadsheetId,
      range: ref(SHEET.config, `A${row}:C${row}`),
      valueInputOption: 'RAW',
      requestBody: { values: [[key, value, description]] },
    }),
  )
}

export const INVESTMENTS_SCRIPT: ScriptTarget = {
  title: 'Carteira',
  path: ['apps-script', 'investments', 'Code.gs'],
  readConfig: readInvestmentsConfig,
  writeConfig: writeInvestmentsConfig,
}
