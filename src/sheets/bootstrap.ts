import type { sheets_v4 } from 'googleapis'
import { resolveTimeZone } from '@/lib/dates'
import { call, readValues as values, type SheetsContext } from './client'
import { MIGRATIONS } from './migrations'
import {
  CONFIG_SHEET,
  DATA_SHEETS,
  NUMBER_FORMAT,
  SCHEMA_VERSION,
  SCHEMA_VERSION_KEY,
  SHEET,
  SPREADSHEET_LOCALE,
  VALIDATIONS,
  columnLetter,
  namesRange,
  ref,
  type DataSheetSpec,
} from './schema'

/**
 * Instalador: cria/atualiza as abas de DADOS a partir do contrato. Idempotente —
 * rodar de novo não duplica nada nem apaga dado. Só toca estrutura e aparência;
 * nunca escreve lançamento.
 */

export class SchemaDriftError extends Error {
  override name = 'SchemaDriftError'
}

const DEFAULT_SHEET_NAMES = ['Página1', 'Sheet1', 'Planilha1']
const MIN_ROWS = 2000
const HEADER_BG = { red: 0.17, green: 0.24, blue: 0.31 }
const DERIVED_BG = { red: 0.42, green: 0.45, blue: 0.5 }

type Meta = sheets_v4.Schema$Spreadsheet
const titleOf = (s: sheets_v4.Schema$Sheet) => s.properties?.title ?? ''

async function getMeta(ctx: SheetsContext): Promise<Meta> {
  const res = await call(() =>
    ctx.api.spreadsheets.get({
      spreadsheetId: ctx.spreadsheetId,
      fields: 'properties(locale,timeZone),sheets(properties(sheetId,title,index,gridProperties))',
    }),
  )
  return res.data
}

export async function readSchemaVersion(ctx: SheetsContext, meta?: Meta): Promise<number | null> {
  const m = meta ?? (await getMeta(ctx))
  if (!m.sheets?.some((s) => titleOf(s) === SHEET.config)) return null
  const rows = await values(ctx, ref(SHEET.config, 'A:B'))
  const row = rows.find((r) => r[0] === SCHEMA_VERSION_KEY)
  const n = Number(row?.[1])
  return Number.isInteger(n) ? n : null
}

/** Recusa seguir se uma aba COM DADOS tem cabeçalho diferente do contrato. */
async function checkDrift(ctx: SheetsContext, meta: Meta): Promise<void> {
  const existing = new Set((meta.sheets ?? []).map(titleOf))
  for (const spec of DATA_SHEETS.filter((s) => existing.has(s.title))) {
    const last = columnLetter(spec.writableColumns - 1)
    const rows = await values(ctx, ref(spec.title, `A1:${last}2`))
    const hasData = (rows[1] ?? []).some((c) => String(c ?? '').trim() !== '')
    if (!hasData) continue
    const header = rows[0] ?? []
    const diffs = spec.columns
      .slice(0, spec.writableColumns)
      .map((c, i) => ({ c, found: String(header[i] ?? '') }))
      .filter(({ c, found }) => found !== c.header)
    if (diffs.length > 0) {
      throw new SchemaDriftError(
        `A aba "${spec.title}" já tem dados e o cabeçalho diverge do contrato: ` +
          diffs.map(({ c, found }, i) => `coluna ${columnLetter(spec.columns.indexOf(c))} esperava "${c.header}" e achou "${found}"${i >= 3 ? '…' : ''}`).slice(0, 4).join('; ') +
          '. Não reordene colunas das abas de dados — registre uma migração em src/sheets/migrations.ts.',
      )
    }
  }
}

export interface InstallReport {
  lines: string[]
}

export async function installSheet(ctx: SheetsContext): Promise<InstallReport> {
  const lines: string[] = []
  let meta = await getMeta(ctx)

  const version = await readSchemaVersion(ctx, meta)
  if (version !== null && version > SCHEMA_VERSION) {
    throw new SchemaDriftError(`A planilha está na versão ${version} e este código só conhece até a ${SCHEMA_VERSION}. Atualize o código.`)
  }
  const pending = MIGRATIONS.filter((m) => version !== null && m.to > version && m.touchesData)
  if (pending.length > 0) {
    throw new SchemaDriftError(`Há migração pendente que toca dados: ${pending.map((m) => `v${m.to} ${m.title}`).join(', ')}. Rode a migração antes de instalar.`)
  }
  await checkDrift(ctx, meta)

  // --- 1. estrutura: propriedades, abas ------------------------------------
  const timeZone = resolveTimeZone()
  const requests: sheets_v4.Schema$Request[] = []
  if (meta.properties?.locale !== SPREADSHEET_LOCALE || meta.properties?.timeZone !== timeZone) {
    requests.push({
      updateSpreadsheetProperties: { properties: { locale: SPREADSHEET_LOCALE, timeZone }, fields: 'locale,timeZone' },
    })
    lines.push(`locale ${SPREADSHEET_LOCALE} e fuso ${timeZone}`)
  }

  const have = new Set((meta.sheets ?? []).map(titleOf))
  const missing = DATA_SHEETS.filter((s) => !have.has(s.title))
  // Aba padrão vazia é renomeada em vez de apagada.
  const fresh = (meta.sheets ?? []).find((s) => DEFAULT_SHEET_NAMES.includes(titleOf(s)))
  let reuseDefault = false
  if (fresh && missing.length > 0 && missing[0]) {
    const probe = await values(ctx, ref(titleOf(fresh), 'A1:Z50'))
    reuseDefault = probe.every((r) => r.every((c) => String(c ?? '').trim() === ''))
    if (reuseDefault) {
      requests.push({
        updateSheetProperties: { properties: { sheetId: fresh.properties?.sheetId, title: missing[0].title }, fields: 'title' },
      })
      lines.push(`aba "${titleOf(fresh)}" renomeada para "${missing[0].title}"`)
    }
  }
  for (const spec of missing.slice(reuseDefault ? 1 : 0)) {
    requests.push({ addSheet: { properties: { title: spec.title } } })
    lines.push(`aba "${spec.title}" criada`)
  }
  if (requests.length > 0) {
    await call(() => ctx.api.spreadsheets.batchUpdate({ spreadsheetId: ctx.spreadsheetId, requestBody: { requests } }))
    meta = await getMeta(ctx)
  }

  // --- 2. sonda do dialeto de fórmula --------------------------------------
  await probeDialect(ctx)

  // --- 3. cabeçalhos e fórmulas derivadas ----------------------------------
  const data: sheets_v4.Schema$ValueRange[] = DATA_SHEETS.map((spec) => ({
    range: ref(spec.title, `A1:${columnLetter(spec.columns.length - 1)}1`),
    values: [spec.columns.map((c) => c.arrayFormula ?? c.header)],
  }))
  await call(() =>
    ctx.api.spreadsheets.values.batchUpdate({
      spreadsheetId: ctx.spreadsheetId,
      requestBody: { valueInputOption: 'USER_ENTERED', data },
    }),
  )

  // --- 4. aparência: grade, formatos, larguras, listas ---------------------
  const sheetIds = new Map((meta.sheets ?? []).map((s) => [titleOf(s), s.properties?.sheetId ?? 0]))
  const grid = new Map((meta.sheets ?? []).map((s) => [titleOf(s), s.properties?.gridProperties]))
  const styling = DATA_SHEETS.flatMap((spec, index) =>
    styleRequests(spec, index, sheetIds.get(spec.title) ?? 0, grid.get(spec.title) ?? {}),
  )
  await call(() => ctx.api.spreadsheets.batchUpdate({ spreadsheetId: ctx.spreadsheetId, requestBody: { requests: styling } }))

  // --- 5. versão do schema --------------------------------------------------
  await writeConfig(ctx, SCHEMA_VERSION_KEY, SCHEMA_VERSION, 'Versão do schema da planilha. Não edite.')
  lines.push(`schema v${SCHEMA_VERSION} (${version === null ? 'instalação nova' : `já estava na v${version}`})`)
  return { lines }
}

function styleRequests(
  spec: DataSheetSpec,
  index: number,
  sheetId: number,
  grid: sheets_v4.Schema$GridProperties,
): sheets_v4.Schema$Request[] {
  const out: sheets_v4.Schema$Request[] = []
  const col = (i: number, startRow = 1): sheets_v4.Schema$GridRange => ({
    sheetId,
    startRowIndex: startRow,
    startColumnIndex: i,
    endColumnIndex: i + 1,
  })

  out.push({
    updateSheetProperties: {
      properties: {
        sheetId,
        index,
        // Nunca encolhe: o usuário pode ter linhas/colunas próprias.
        gridProperties: {
          rowCount: Math.max(grid.rowCount ?? 0, MIN_ROWS),
          columnCount: Math.max(grid.columnCount ?? 0, spec.columns.length),
          frozenRowCount: 1,
        },
      },
      fields: 'index,gridProperties.rowCount,gridProperties.columnCount,gridProperties.frozenRowCount',
    },
  })

  spec.columns.forEach((c, i) => {
    const derived = c.arrayFormula !== undefined
    out.push({
      repeatCell: {
        range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: i, endColumnIndex: i + 1 },
        cell: {
          userEnteredFormat: {
            backgroundColor: derived ? DERIVED_BG : HEADER_BG,
            textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } },
            verticalAlignment: 'MIDDLE',
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat,verticalAlignment)',
      },
    })
    const format = NUMBER_FORMAT[c.format ?? 'text']
    if (format) {
      out.push({
        repeatCell: {
          range: col(i),
          cell: { userEnteredFormat: { numberFormat: { type: format.type, pattern: format.pattern } } },
          fields: 'userEnteredFormat.numberFormat',
        },
      })
    }
    if (c.width) {
      out.push({
        updateDimensionProperties: {
          range: { sheetId, dimension: 'COLUMNS', startIndex: i, endIndex: i + 1 },
          properties: { pixelSize: c.width },
          fields: 'pixelSize',
        },
      })
    }
    if (c.format === 'boolean') {
      out.push({ setDataValidation: { range: col(i), rule: { condition: { type: 'BOOLEAN' } } } })
    }
    const validation = VALIDATIONS[spec.title]?.[c.key]
    if (validation) {
      out.push({
        setDataValidation: {
          range: col(i),
          rule:
            'list' in validation
              ? {
                  condition: { type: 'ONE_OF_LIST', values: validation.list.map((v) => ({ userEnteredValue: v })) },
                  showCustomUi: true,
                  strict: true,
                }
              : {
                  condition: { type: 'ONE_OF_RANGE', values: [{ userEnteredValue: namesRange(validation.names) }] },
                  showCustomUi: true,
                  // Só avisa: o codec valida de qualquer jeito e uma conta nova pode ainda não estar cadastrada.
                  strict: false,
                },
        },
      })
    }
  })
  return out
}

/** Escreve uma fórmula-sonda e confirma que o dialeto `;` é aceito. */
async function probeDialect(ctx: SheetsContext): Promise<void> {
  const cell = ref(SHEET.config, 'F1')
  await call(() =>
    ctx.api.spreadsheets.values.update({
      spreadsheetId: ctx.spreadsheetId,
      range: cell,
      valueInputOption: 'USER_ENTERED',
      requestBody: { values: [['=IF(1=1;"OK";"FAIL")']] },
    }),
  )
  const got = (await values(ctx, cell))[0]?.[0]
  await call(() => ctx.api.spreadsheets.values.clear({ spreadsheetId: ctx.spreadsheetId, range: cell }))
  if (got !== 'OK') {
    throw new Error(`O Sheets não aceitou o dialeto de fórmula com ";" (voltou ${JSON.stringify(got)}). Confira se o locale da planilha é ${SPREADSHEET_LOCALE}.`)
  }
}

/** Grava (ou atualiza) uma chave em `Config`. */
export async function writeConfig(ctx: SheetsContext, key: string, value: string | number, description: string): Promise<void> {
  const rows = await values(ctx, ref(SHEET.config, 'A:A'))
  const found = rows.findIndex((r) => r[0] === key)
  const row = (found >= 0 ? found : Math.max(rows.length, 1)) + 1
  await call(() =>
    ctx.api.spreadsheets.values.update({
      spreadsheetId: ctx.spreadsheetId,
      range: ref(SHEET.config, `A${row}:${columnLetter(CONFIG_SHEET.writableColumns - 1)}${row}`),
      valueInputOption: 'USER_ENTERED',
      requestBody: { values: [[key, value, description]] },
    }),
  )
}

/** Lê uma chave de `Config` (`null` se a aba ou a chave não existir). */
export async function readConfig(ctx: SheetsContext, key: string): Promise<string | null> {
  try {
    const rows = await values(ctx, ref(SHEET.config, 'A:B'))
    const row = rows.find((r) => r[0] === key)
    return row?.[1] === undefined || row[1] === '' ? null : String(row[1])
  } catch (error) {
    // 400 = a aba Config ainda não existe (planilha não instalada).
    if ((error as { code?: number }).code === 400) return null
    throw error
  }
}
