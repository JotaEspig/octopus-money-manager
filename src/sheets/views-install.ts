import type { sheets_v4 } from 'googleapis'
import { call, type SheetsContext } from './client'
import { readAll } from './repositories'
import { NUMBER_FORMAT, SHEET, SHEET_ORDER, ref } from './schema'
import { buildViews, DASH, FAT, type ChartDef, type Rect, type ViewFormat, type ViewSelections, type ViewSpec } from './views'

/**
 * Instala as abas de apresentação. São reconstruídas INTEIRAS a cada execução
 * (valores, formatos, listas e gráficos) — nunca guardam dado. Única coisa
 * preservada: o mês escolhido no Painel.
 */

const HEADER_BG = { red: 0.17, green: 0.24, blue: 0.31 }
const WHITE = { red: 1, green: 1, blue: 1 }
const GRAY = { red: 0.45, green: 0.45, blue: 0.45 }
/** A QUERY derrama tabelas para baixo; folga para muitas categorias. */
const MIN_ROWS = 400

const FORMATS: Record<ViewFormat, { type: string; pattern: string }> = {
  brl: NUMBER_FORMAT.brl ?? { type: 'CURRENCY', pattern: '"R$" #,##0.00' },
  date: NUMBER_FORMAT.date ?? { type: 'DATE', pattern: 'dd/mm/yyyy' },
  // Três seções (positivo;negativo;zero): o zero fica vazio em vez de 30/12/1899.
  dateOrBlank: { type: 'DATE', pattern: 'dd/mm/yyyy;;' },
  integer: NUMBER_FORMAT.integer ?? { type: 'NUMBER', pattern: '0' },
  percent: { type: 'PERCENT', pattern: '0.0%' },
  month: { type: 'DATE', pattern: 'mmm/yyyy' },
}

const INPUT_BG = { red: 1, green: 0.96, blue: 0.78 }

export async function installViews(ctx: SheetsContext, options: { statementRows?: number } = {}): Promise<string[]> {
  const lines: string[] = []
  const data = await readAll(ctx)
  const activeCards = data.accounts.filter((a) => a.kind === 'credit_card' && !data.archivedAccountIds.has(a.id)).map((a) => a.name)
  let meta = await getMeta(ctx)

  const titleOf = (s: sheets_v4.Schema$Sheet) => s.properties?.title ?? ''
  // Padrão do seletor: o primeiro cartão que TEM lançamentos (o "Card" padrão do app costuma nunca ser usado).
  const usedCard = data.accounts.find(
    (a) => a.kind === 'credit_card' && !data.archivedAccountIds.has(a.id) && data.transactions.some((t) => t.accountId === a.id),
  )?.name
  const selections = await readSelections(ctx, meta, activeCards, usedCard ?? null)
  const views = buildViews(selections, options)

  // --- 1. cria o que falta ---------------------------------------------------
  const have = new Set((meta.sheets ?? []).map(titleOf))
  const missing = views.filter((v) => !have.has(v.title))
  if (missing.length > 0) {
    await batch(ctx, missing.map((v) => ({ addSheet: { properties: { title: v.title } } })))
    meta = await getMeta(ctx)
    lines.push(`abas criadas: ${missing.map((v) => v.title).join(', ')}`)
  }
  const sheetId = new Map((meta.sheets ?? []).map((s) => [titleOf(s), s.properties?.sheetId ?? 0]))
  const idOf = (title: string) => {
    const id = sheetId.get(title)
    if (id === undefined) throw new Error(`Aba "${title}" não encontrada`)
    return id
  }

  // --- 2. limpa tudo (valores, formato, validação, gráficos) -------------------
  await call(() =>
    ctx.api.spreadsheets.values.batchClear({
      spreadsheetId: ctx.spreadsheetId,
      requestBody: { ranges: views.map((v) => `'${v.title}'`) },
    }),
  )
  const wipe: sheets_v4.Schema$Request[] = []
  for (const v of views) {
    const sheet = (meta.sheets ?? []).find((s) => titleOf(s) === v.title)
    for (const chart of sheet?.charts ?? []) wipe.push({ deleteEmbeddedObject: { objectId: chart.chartId } })
    wipe.push({ repeatCell: { range: { sheetId: idOf(v.title) }, cell: {}, fields: 'userEnteredFormat,dataValidation' } })
  }
  await batch(ctx, wipe)

  // --- 3. escreve fórmulas e rótulos --------------------------------------------
  await call(() =>
    ctx.api.spreadsheets.values.batchUpdate({
      spreadsheetId: ctx.spreadsheetId,
      requestBody: {
        valueInputOption: 'USER_ENTERED',
        data: views.map((v) => ({ range: ref(v.title, 'A1'), values: v.grid.toRows() as unknown[][] })),
      },
    }),
  )

  // --- 4. aparência, listas, gráficos, ordem ---------------------------------------
  const styling = views.flatMap((v) => styleRequests(v, idOf(v.title), idOf))
  SHEET_ORDER.filter((t) => sheetId.has(t)).forEach((title, index) => {
    styling.push({ updateSheetProperties: { properties: { sheetId: idOf(title), index }, fields: 'index' } })
  })
  await batch(ctx, styling)

  lines.push(`abas de apresentação: ${views.map((v) => v.title).join(', ')}`)
  lines.push(`cartões de crédito ativos: ${activeCards.length > 0 ? activeCards.map((n) => n.trim()).join(', ') : 'nenhum'} (a lista da aba Faturas é automática)`)
  return lines
}

/** Lê uma célula de entrada com `FORMULA`: valor digitado/escolhido volta como está; padrão volta como `=...`. */
async function readInput(ctx: SheetsContext, meta: sheets_v4.Schema$Spreadsheet, sheet: string, cell: string): Promise<unknown> {
  if (!meta.sheets?.some((s) => s.properties?.title === sheet)) return null
  const res = await call(() =>
    ctx.api.spreadsheets.values.get({ spreadsheetId: ctx.spreadsheetId, range: ref(sheet, cell), valueRenderOption: 'FORMULA' }),
  )
  return res.data.values?.[0]?.[0] ?? null
}

/**
 * As escolhas da pessoa (mês do Painel, cartão de Faturas) sobrevivem à
 * reinstalação — mas só se forem ESCOLHA, não a fórmula padrão, e o cartão
 * ainda tiver que existir.
 */
async function readSelections(
  ctx: SheetsContext,
  meta: sheets_v4.Schema$Spreadsheet,
  activeCards: string[],
  defaultCard: string | null,
): Promise<ViewSelections> {
  const month = await readInput(ctx, meta, SHEET.dashboard, DASH.monthCell)
  const card = await readInput(ctx, meta, SHEET.statements, FAT.selector)
  const saved = typeof card === 'string' && !card.startsWith('=') && activeCards.includes(card) ? card : null
  return {
    month: typeof month === 'number' ? month : null,
    card: saved ?? defaultCard,
  }
}

async function getMeta(ctx: SheetsContext): Promise<sheets_v4.Schema$Spreadsheet> {
  const res = await call(() =>
    ctx.api.spreadsheets.get({
      spreadsheetId: ctx.spreadsheetId,
      fields: 'sheets(properties(sheetId,title,gridProperties),charts(chartId))',
    }),
  )
  return res.data
}

async function batch(ctx: SheetsContext, requests: sheets_v4.Schema$Request[]): Promise<void> {
  if (requests.length === 0) return
  await call(() => ctx.api.spreadsheets.batchUpdate({ spreadsheetId: ctx.spreadsheetId, requestBody: { requests } }))
}

const grid = (sheetId: number, r: Rect): sheets_v4.Schema$GridRange => ({
  sheetId,
  startRowIndex: r.r0 - 1,
  endRowIndex: r.r1,
  startColumnIndex: r.c0 - 1,
  endColumnIndex: r.c1,
})

const rgb = (hex: string) => {
  const n = Number.parseInt(hex.replace('#', ''), 16)
  return { red: ((n >> 16) & 255) / 255, green: ((n >> 8) & 255) / 255, blue: (n & 255) / 255 }
}

function styleRequests(v: ViewSpec, sheetId: number, idOf: (title: string) => number): sheets_v4.Schema$Request[] {
  const out: sheets_v4.Schema$Request[] = []
  const cols = Math.max(v.widths.length, v.grid.toRows()[0]?.length ?? 0) + 2

  out.push({
    updateSheetProperties: {
      properties: {
        sheetId,
        tabColorStyle: { rgbColor: v.tabColor },
        gridProperties: { rowCount: MIN_ROWS, columnCount: cols, frozenRowCount: v.frozenRows, hideGridlines: true },
      },
      fields: 'tabColorStyle,gridProperties.rowCount,gridProperties.columnCount,gridProperties.frozenRowCount,gridProperties.hideGridlines',
    },
  })
  v.widths.forEach((w, i) =>
    out.push({
      updateDimensionProperties: {
        range: { sheetId, dimension: 'COLUMNS', startIndex: i, endIndex: i + 1 },
        properties: { pixelSize: w },
        fields: 'pixelSize',
      },
    }),
  )

  const paint = (rects: Rect[], format: sheets_v4.Schema$CellFormat, fields: string) =>
    rects.forEach((r) => out.push({ repeatCell: { range: grid(sheetId, r), cell: { userEnteredFormat: format }, fields } }))

  for (const f of v.formats) {
    out.push({
      repeatCell: {
        range: grid(sheetId, f.rect),
        cell: { userEnteredFormat: { numberFormat: FORMATS[f.format] } },
        fields: 'userEnteredFormat.numberFormat',
      },
    })
  }
  paint(v.headers, { backgroundColor: HEADER_BG, textFormat: { bold: true, foregroundColor: WHITE }, verticalAlignment: 'MIDDLE' }, 'userEnteredFormat(backgroundColor,textFormat,verticalAlignment)')
  paint(v.titles, { textFormat: { bold: true, fontSize: 16 } }, 'userEnteredFormat.textFormat')
  paint(v.labels, { textFormat: { bold: true } }, 'userEnteredFormat.textFormat')
  paint(v.muted, { textFormat: { foregroundColor: GRAY, italic: true } }, 'userEnteredFormat.textFormat')
  paint(v.inputs, { backgroundColor: INPUT_BG, textFormat: { bold: true, foregroundColor: { red: 0, green: 0, blue: 0 } } }, 'userEnteredFormat(backgroundColor,textFormat)')

  for (const val of v.validations) {
    out.push({
      setDataValidation: {
        range: grid(sheetId, val.rect),
        rule: {
          condition: { type: 'ONE_OF_RANGE', values: [{ userEnteredValue: `=${val.sourceRange}` }] },
          showCustomUi: true,
          strict: false,
        },
      },
    })
  }
  for (const c of v.charts) out.push({ addChart: { chart: chartSpec(c, sheetId, idOf) } })
  return out
}

function chartSpec(c: ChartDef, hostSheetId: number, idOf: (title: string) => number): sheets_v4.Schema$EmbeddedChart {
  const source = (s: { sheet: string; rect: Rect }): sheets_v4.Schema$ChartData => ({
    sourceRange: { sources: [grid(idOf(s.sheet), s.rect)] },
  })
  const position: sheets_v4.Schema$EmbeddedObjectPosition = {
    overlayPosition: {
      anchorCell: { sheetId: hostSheetId, rowIndex: c.anchor.row - 1, columnIndex: c.anchor.col - 1 },
      offsetXPixels: c.anchor.offsetX ?? 0,
      offsetYPixels: c.anchor.offsetY ?? 0,
      widthPixels: c.width,
      heightPixels: c.height,
    },
  }
  if (c.type === 'PIE') {
    const [series] = c.series
    return {
      position,
      spec: {
        title: c.title,
        pieChart: { legendPosition: 'RIGHT_LEGEND', domain: source(c.domain), series: source(series ?? c.series[0]!), pieHole: 0.45 },
      },
    }
  }
  return {
    position,
    spec: {
      title: c.title,
      basicChart: {
        chartType: c.type,
        legendPosition: c.series.length > 1 ? 'BOTTOM_LEGEND' : 'NO_LEGEND',
        headerCount: 1,
        axis: [{ position: 'BOTTOM_AXIS' }, { position: 'LEFT_AXIS' }],
        domains: [{ domain: source(c.domain) }],
        series: c.series.map((s) => ({
          series: source(s),
          targetAxis: 'LEFT_AXIS',
          ...(s.color ? { colorStyle: { rgbColor: rgb(s.color) } } : {}),
        })),
      },
    },
  }
}
