import type { Account } from '@/domain/types'
import {
  ACCOUNTS_SHEET,
  ACCOUNT_KIND_LABEL,
  KIND_LABEL,
  SHEET,
  TRANSACTIONS_SHEET,
  columnIndex,
  columnLetter,
  openColumn,
  ref,
} from './schema'

/**
 * ABAS DE APRESENTAÇÃO — layout e fórmulas.
 *
 * São 100% derivadas por fórmula das abas de dados e reconstruídas inteiras pelo
 * instalador: nada aqui é dado, e o código nunca escreve nelas fora da
 * instalação. As regras financeiras vivem em `src/domain/`; estas fórmulas as
 * ESPELHAM, e `npm run verify:sheet` compara cada número exibido com o domínio.
 *
 * Dialeto: fórmulas em pt_BR (`;`). Nada de decimal literal (`0.5` viraria
 * `0,5`) nem de `TEXT(data;"yyyy-mm")` (o código de data muda com o locale).
 */

// ---------------------------------------------------------------------------
// Tipos de especificação
// ---------------------------------------------------------------------------

/** Retângulo 1-based inclusivo. */
export interface Rect {
  r0: number
  r1: number
  c0: number
  c1: number
}

/** `dateOrBlank`: data que some quando o valor é 0 (MINIFS/MAXIFS sem correspondência dão 0 = 30/12/1899). */
export type ViewFormat = 'brl' | 'percent' | 'month' | 'date' | 'dateOrBlank' | 'integer'

export interface ChartDef {
  type: 'COLUMN' | 'LINE' | 'PIE'
  title: string
  domain: { sheet: string; rect: Rect }
  series: { sheet: string; rect: Rect; color?: string }[]
  /** Célula âncora 1-based e deslocamento em pixels. */
  anchor: { row: number; col: number; offsetX?: number; offsetY?: number }
  width: number
  height: number
}

export interface ViewSpec {
  title: string
  grid: Grid
  /** Largura por coluna (índice 0 = A). */
  widths: number[]
  formats: { rect: Rect; format: ViewFormat }[]
  /** Faixas com estilo de cabeçalho de tabela. */
  headers: Rect[]
  /** Células de título grande. */
  titles: Rect[]
  /** Rótulos em negrito. */
  labels: Rect[]
  /** Células auxiliares em cinza. */
  muted: Rect[]
  /** Células em que a PESSOA escolhe algo (mês, cartão): destacadas. */
  inputs: Rect[]
  validations: { rect: Rect; sourceRange: string }[]
  charts: ChartDef[]
  frozenRows: number
  tabColor: { red: number; green: number; blue: number }
}

export class Grid {
  private cells = new Map<string, string | number>()
  private maxRow = 0
  private maxCol = 0

  set(row: number, col: number, value: string | number): this {
    this.cells.set(`${row},${col}`, value)
    this.maxRow = Math.max(this.maxRow, row)
    this.maxCol = Math.max(this.maxCol, col)
    return this
  }

  /** Linhas de A1 até a última célula usada; vazio vira `''`. */
  toRows(): (string | number)[][] {
    return Array.from({ length: this.maxRow }, (_, r) =>
      Array.from({ length: this.maxCol }, (_, c) => this.cells.get(`${r + 1},${c + 1}`) ?? ''),
    )
  }

  get formulas(): string[] {
    return [...this.cells.values()].filter((v): v is string => typeof v === 'string' && v.startsWith('='))
  }
}

// ---------------------------------------------------------------------------
// Fórmulas sobre o livro-razão
// ---------------------------------------------------------------------------

const TX = TRANSACTIONS_SHEET

/** Coluna inteira da aba de lançamentos, em intervalo aberto (`'aba'!$H$2:$H`). */
const tx = (key: string) => ref(SHEET.transactions, openColumn(TX, key))
const ac = (key: string) => ref(SHEET.accounts, openColumn(ACCOUNTS_SHEET, key))

/**
 * `"<>"&TRUE` e não `"<>TRUE"`: concatenar o booleano devolve o texto do locale
 * (VERDADEIRO em pt_BR), que o critério entende. Também casa célula VAZIA —
 * linha colada sem a caixa de seleção não some dos totais.
 */
const NOT_TRUE = '"<>"&TRUE'

interface SumOptions {
  kind: string
  account?: string
  toAccount?: string
  /** Expressão de data: `>=`. */
  from?: string
  /** Expressão de data: `<`. */
  before?: string
  /** Expressão de data: `<=`. */
  upTo?: string
  /** Respeita "Fora dos relatórios". Saldo NÃO respeita: aquilo não altera saldo. */
  reportable?: boolean
}

/** `SUMIFS` do valor, sempre ignorando linhas excluídas. */
export function sumTx(o: SumOptions): string {
  const pairs: string[] = [`${tx('kind')};"${o.kind}"`]
  if (o.account) pairs.push(`${tx('account')};${o.account}`)
  if (o.toAccount) pairs.push(`${tx('toAccount')};${o.toAccount}`)
  if (o.from) pairs.push(`${tx('date')};">="&${o.from}`)
  if (o.before) pairs.push(`${tx('date')};"<"&${o.before}`)
  if (o.upTo) pairs.push(`${tx('date')};"<="&${o.upTo}`)
  pairs.push(`${tx('deleted')};${NOT_TRUE}`)
  if (o.reportable) pairs.push(`${tx('excludeFromReports')};${NOT_TRUE}`)
  // ROUND: somar centavos em ponto flutuante deixa ruído (0,1+0,2) que quebra comparações como `pago >= total`.
  return `ROUND(SUMIFS(${tx('amount')};${pairs.join(';')});2)`
}

/** Patrimônio líquido de TODAS as contas: transferência se anula, ajuste conta. */
export function netWorthExpr(upTo?: string): string {
  const o = upTo ? { upTo } : {}
  return `ROUND(${sumTx({ kind: KIND_LABEL.income, ...o })}+${sumTx({ kind: KIND_LABEL.adjustment, ...o })}-${sumTx({ kind: KIND_LABEL.expense, ...o })};2)`
}

/** Saldo de uma conta (célula com o NOME dela). `upTo` omitido = inclui o futuro. */
export function balanceExpr(nameCell: string, upTo?: string): string {
  const o = upTo ? { upTo } : {}
  const sum = [
    sumTx({ kind: KIND_LABEL.income, account: nameCell, ...o }),
    sumTx({ kind: KIND_LABEL.adjustment, account: nameCell, ...o }),
    `-${sumTx({ kind: KIND_LABEL.expense, account: nameCell, ...o })}`,
    `-${sumTx({ kind: KIND_LABEL.transfer, account: nameCell, ...o })}`,
    sumTx({ kind: KIND_LABEL.transfer, toAccount: nameCell, ...o }),
  ].join('+').replace(/\+-/g, '-')
  return `ROUND(${sum};2)`
}

const firstOfMonth = (dateExpr: string) => `DATE(YEAR(${dateExpr});MONTH(${dateExpr});1)`
const TODAY_MONTH = firstOfMonth('TODAY()')

// ---------------------------------------------------------------------------
// Layout (constantes compartilhadas com verify:sheet)
// ---------------------------------------------------------------------------

export const FLOW = {
  headerRow: 4,
  firstRow: 5,
  monthsBack: 17,
  monthsAhead: 6,
  get rows() {
    return this.monthsBack + this.monthsAhead + 1
  },
  get lastRow() {
    return this.firstRow + this.rows - 1
  },
  /** Linha do mês corrente. */
  get currentRow() {
    return this.firstRow + this.monthsBack
  },
  col: { month: 1, income: 2, expense: 3, result: 4, savings: 5, netWorth: 6, status: 7 },
} as const

export const BAL = {
  headerRow: 6,
  firstRow: 7,
  rows: 60,
  get lastRow() {
    return this.firstRow + this.rows - 1
  },
  col: { name: 1, kind: 2, today: 3, projected: 4 },
  /** Células do resumo. */
  netWorth: 'B3',
  assets: 'D3',
  debts: 'B4',
  diff: 'D4',
} as const

export const CATV = {
  monthCell: 'B2',
  headerRow: 5,
  firstRow: 6,
  /** Primeira coluna de cada tabela (1-based). */
  tables: { expense: 1, income: 5, subcategory: 9 },
} as const

export const DASH = {
  monthCell: 'B3',
  rows: { income: 6, expense: 7, result: 8, savings: 9, expenseDelta: 10, netWorth: 11, cardDebt: 12 },
  typeFirstRow: 15,
  cardsHeaderRow: 22,
  cardsFirstRow: 23,
  /**
   * Cada gráfico tem a SUA célula âncora, sem deslocamento em pixels: o Sheets
   * limita o deslocamento ao tamanho da célula e os gráficos acabavam
   * sobrepostos. A posição em pixels sai das larguras de coluna (fixas abaixo)
   * e da altura padrão de linha (21px); `views.test.ts` confere que não se cruzam.
   */
  charts: { barCol: 6, pieCol: 12, lineRow: 16 },
  /** Largura das colunas depois do espaçador (F em diante), onde ficam os gráficos. */
  chartColumnWidth: 100,
  chartColumns: 13,
} as const

/** Altura padrão de linha do Sheets, em pixels. */
export const DEFAULT_ROW_HEIGHT = 21

/**
 * Gráficos NUNCA ancorados dentro de linhas congeladas: o Sheets desenha objeto
 * ancorado ali fora do lugar (cobriu as tabelas do Painel). Por isso o Painel
 * não congela linhas e os gráficos das outras abas começam abaixo da área congelada.
 */

export const FAT = {
  /** Lista suspensa do cartão cujas faturas o bloco mostra. */
  selector: 'B1',
  headerRow: 5,
  firstRow: 6,
  rows: 60,
  get lastRow() {
    return this.firstRow + this.rows - 1
  },
  /** Deslocamentos de coluna dentro do bloco (0 = primeira). */
  col: { month: 0, closes: 1, due: 2, total: 3, paid: 4, open: 5, status: 6, prevClose: 7, cumulative: 8 },
  /** Resumo de TODOS os cartões de crédito ativos, à direita do bloco (coluna L em diante). */
  summary: {
    firstCol: 12,
    headerRow: 5,
    firstRow: 6,
    rows: 8,
    col: { name: 0, closing: 1, due: 2, lastClosing: 3, dueOfLast: 4, closedUnpaid: 5, inProgress: 6 },
  },
} as const

const COLORS = {
  green: '#2e7d32',
  red: '#c62828',
  blue: '#1565c0',
} as const

const rect = (r0: number, c0: number, r1 = r0, c1 = c0): Rect => ({ r0, r1, c0, c1 })
const addr = (row: number, col: number) => `${columnLetter(col - 1)}${row}`
const absAddr = (row: number, col: number) => `$${columnLetter(col - 1)}$${row}`

function baseView(title: string, tab: ViewSpec['tabColor']): ViewSpec {
  return { title, grid: new Grid(), widths: [], formats: [], headers: [], titles: [], labels: [], muted: [], inputs: [], validations: [], charts: [], frozenRows: 0, tabColor: tab }
}

// ---------------------------------------------------------------------------
// Fluxo mensal
// ---------------------------------------------------------------------------

export function buildFlowView(): ViewSpec {
  const v = baseView(SHEET.flow, { red: 0.1, green: 0.5, blue: 0.4 })
  const g = v.grid
  const c = FLOW.col
  g.set(1, 1, 'Fluxo mensal')
  g.set(2, 1, 'Receitas e despesas desconsideram lançamentos marcados "Fora dos relatórios". Meses futuros mostram o que já está lançado (parcelas e recorrências).')
  ;['Mês', 'Receitas', 'Despesas', 'Resultado', 'Taxa de poupança', 'Patrimônio líquido (fim do mês)', 'Situação'].forEach((h, i) => g.set(FLOW.headerRow, i + 1, h))

  for (let i = 0; i < FLOW.rows; i++) {
    const r = FLOW.firstRow + i
    const m = `$${columnLetter(c.month - 1)}${r}` // coluna fixa, linha relativa
    g.set(r, c.month, i === 0 ? `=EDATE(${TODAY_MONTH};-${FLOW.monthsBack})` : `=EDATE(${addr(r - 1, c.month)};1)`)
    const month = { from: m, before: `EDATE(${m};1)`, reportable: true }
    g.set(r, c.income, `=${sumTx({ kind: KIND_LABEL.income, ...month })}`)
    g.set(r, c.expense, `=${sumTx({ kind: KIND_LABEL.expense, ...month })}`)
    g.set(r, c.result, `=ROUND(${addr(r, c.income)}-${addr(r, c.expense)};2)`)
    g.set(r, c.savings, `=IF(${addr(r, c.income)}=0;"";${addr(r, c.result)}/${addr(r, c.income)})`)
    const eom = `EOMONTH(${m};0)`
    g.set(r, c.netWorth, `=IF(COUNTIFS(${tx('date')};"<="&${eom};${tx('deleted')};${NOT_TRUE})=0;"";${netWorthExpr(eom)})`)
    g.set(r, c.status, `=IF(${m}>${TODAY_MONTH};"Previsto";IF(${m}=${TODAY_MONTH};"Atual";"Realizado"))`)
  }

  const body = (col: number) => rect(FLOW.firstRow, col, FLOW.lastRow, col)
  v.formats.push(
    { rect: body(c.month), format: 'month' },
    { rect: rect(FLOW.firstRow, c.income, FLOW.lastRow, c.result), format: 'brl' },
    { rect: body(c.savings), format: 'percent' },
    { rect: body(c.netWorth), format: 'brl' },
  )
  v.headers.push(rect(FLOW.headerRow, 1, FLOW.headerRow, 7))
  v.titles.push(rect(1, 1))
  v.muted.push(rect(2, 1))
  v.widths = [110, 130, 130, 130, 130, 210, 110]
  v.frozenRows = FLOW.headerRow
  return v
}

// ---------------------------------------------------------------------------
// Saldos
// ---------------------------------------------------------------------------

export function buildBalancesView(): ViewSpec {
  const v = baseView(SHEET.balances, { red: 0.1, green: 0.4, blue: 0.7 })
  const g = v.grid
  const c = BAL.col
  const first = BAL.firstRow
  const last = BAL.lastRow
  const todayCol = columnLetter(c.today - 1)

  g.set(1, 1, 'Saldos por conta')
  g.set(3, 1, 'Patrimônio líquido').set(3, 2, `=ROUND(SUM(${todayCol}${first}:${todayCol}${last});2)`)
  g.set(3, 3, 'Ativos').set(3, 4, `=ROUND(SUMIF(${todayCol}${first}:${todayCol}${last};">0");2)`)
  g.set(4, 1, 'Dívidas (saldo negativo)').set(4, 2, `=ROUND(SUMIF(${todayCol}${first}:${todayCol}${last};"<0");2)`)
  // Se não for zero: conta arquivada com saldo, ou lançamento numa conta que não existe mais.
  g.set(4, 3, 'Diferença vs. lançamentos').set(4, 4, `=ROUND(${netWorthExpr('TODAY()')}-B3;2)`)
  ;['Conta', 'Tipo', 'Saldo hoje', 'Saldo com lançamentos futuros'].forEach((h, i) => g.set(BAL.headerRow, i + 1, h))

  // Lista de contas ativas (derramada) + fórmulas por linha ao lado.
  g.set(first, c.name, `=IFERROR(FILTER(${ac('name')};${ac('name')}<>"";${ac('archived')}<>TRUE);"")`)
  for (let r = first; r <= last; r++) {
    const name = `$A${r}`
    g.set(r, c.kind, `=IF(${name}="";"";IFERROR(INDEX(${ac('kind')};MATCH(${name};${ac('name')};0));""))`)
    g.set(r, c.today, `=IF(${name}="";"";${balanceExpr(name, 'TODAY()')})`)
    g.set(r, c.projected, `=IF(${name}="";"";${balanceExpr(name)})`)
  }

  v.formats.push({ rect: rect(3, 2, 4, 2), format: 'brl' }, { rect: rect(3, 4, 4, 4), format: 'brl' }, { rect: rect(first, c.today, last, c.projected), format: 'brl' })
  v.headers.push(rect(BAL.headerRow, 1, BAL.headerRow, 4))
  v.titles.push(rect(1, 1))
  v.labels.push(rect(3, 1), rect(3, 3), rect(4, 1), rect(4, 3))
  v.widths = [290, 170, 150, 220]
  v.frozenRows = BAL.headerRow
  return v
}

// ---------------------------------------------------------------------------
// Por categoria
// ---------------------------------------------------------------------------

/** `date 'AAAA-MM-DD'` para o QUERY, sem TEXT de data (código de formato muda com o locale). */
const queryDate = (expr: string) => `"date '"&YEAR(${expr})&"-"&TEXT(MONTH(${expr});"00")&"-"&TEXT(DAY(${expr});"00")&"'"`

function categoryQuery(kind: string, groupBy: string[], labels: string[], monthCell: string): string {
  const L = (key: string) => columnLetter(columnIndex(TX, key))
  const last = columnLetter(TX.writableColumns - 1)
  const dataRange = ref(SHEET.transactions, `$A$2:$${last}`)
  const select = [...groupBy.map(L), `sum(${L('amount')})`].join(', ')
  const label = [...groupBy.map((k, i) => `${L(k)} '${labels[i]}'`), `sum(${L('amount')}) '${labels[labels.length - 1]}'`].join(', ')
  return (
    `=IFERROR(QUERY(${dataRange};"select ${select} where ${L('kind')} = '${kind}'` +
    ` and ${L('date')} >= "&${queryDate(monthCell)}&" and ${L('date')} < "&${queryDate(`EDATE(${monthCell};1)`)}&"` +
    ` and ${L('category')} is not null` +
    ` and (${L('deleted')} is null or ${L('deleted')} = false)` +
    ` and (${L('excludeFromReports')} is null or ${L('excludeFromReports')} = false)` +
    ` group by ${groupBy.map(L).join(', ')} order by sum(${L('amount')}) desc label ${label}";0);"Sem lançamentos neste mês")`
  )
}

export function buildCategoryView(): ViewSpec {
  const v = baseView(SHEET.categoryReport, { red: 0.7, green: 0.4, blue: 0.1 })
  const g = v.grid
  const month = absAddr(2, 2)
  const t = CATV.tables
  const first = CATV.firstRow

  g.set(1, 1, 'Por categoria')
  g.set(2, 1, 'Mês analisado').set(2, 2, `=Painel!${DASH.monthCell}`)
  g.set(3, 1, 'Despesas do mês').set(3, 2, `=${sumTx({ kind: KIND_LABEL.expense, from: month, before: `EDATE(${month};1)`, reportable: true })}`)
  g.set(3, 3, 'Sem categoria').set(3, 4, `=ROUND(B3-SUM(B${first}:B);2)`)
  g.set(3, 5, 'Receitas do mês').set(3, 6, `=${sumTx({ kind: KIND_LABEL.income, from: month, before: `EDATE(${month};1)`, reportable: true })}`)
  g.set(3, 7, 'Sem categoria').set(3, 8, `=ROUND(F3-SUM(F${first}:F);2)`)

  /** % do total ao lado de uma tabela derramada pelo QUERY. */
  const pct = (totalCol: number) => {
    const rng = `${addr(first, totalCol)}:${columnLetter(totalCol - 1)}`
    return `=ARRAYFORMULA(IF(${rng}="";"";${rng}/SUM(${rng})))`
  }

  g.set(CATV.headerRow, t.expense, categoryQuery(KIND_LABEL.expense, ['category'], ['Despesas por categoria', 'Total'], month))
  g.set(CATV.headerRow, t.expense + 2, '% do total')
  g.set(first, t.expense + 2, pct(t.expense + 1))

  g.set(CATV.headerRow, t.income, categoryQuery(KIND_LABEL.income, ['category'], ['Receitas por categoria', 'Total'], month))
  g.set(CATV.headerRow, t.income + 2, '% do total')
  g.set(first, t.income + 2, pct(t.income + 1))

  g.set(CATV.headerRow, t.subcategory, categoryQuery(KIND_LABEL.expense, ['category', 'subcategory'], ['Despesas: categoria', 'Subcategoria', 'Total'], month))
  g.set(CATV.headerRow, t.subcategory + 3, '% do total')
  g.set(first, t.subcategory + 3, pct(t.subcategory + 2))

  v.formats.push(
    { rect: rect(2, 2), format: 'month' },
    { rect: rect(3, 2), format: 'brl' },
    { rect: rect(3, 4), format: 'brl' },
    { rect: rect(3, 6), format: 'brl' },
    { rect: rect(3, 8), format: 'brl' },
    { rect: rect(first, t.expense + 1, first + 200, t.expense + 1), format: 'brl' },
    { rect: rect(first, t.expense + 2, first + 200, t.expense + 2), format: 'percent' },
    { rect: rect(first, t.income + 1, first + 200, t.income + 1), format: 'brl' },
    { rect: rect(first, t.income + 2, first + 200, t.income + 2), format: 'percent' },
    { rect: rect(first, t.subcategory + 2, first + 200, t.subcategory + 2), format: 'brl' },
    { rect: rect(first, t.subcategory + 3, first + 200, t.subcategory + 3), format: 'percent' },
  )
  v.headers.push(rect(CATV.headerRow, t.expense, CATV.headerRow, t.expense + 2), rect(CATV.headerRow, t.income, CATV.headerRow, t.income + 2), rect(CATV.headerRow, t.subcategory, CATV.headerRow, t.subcategory + 3))
  v.titles.push(rect(1, 1))
  v.labels.push(rect(2, 1), rect(3, 1), rect(3, 3), rect(3, 5), rect(3, 7))
  v.widths = [230, 130, 110, 130, 230, 130, 110, 110, 230, 190, 130, 110]
  v.frozenRows = CATV.headerRow
  v.charts.push({
    type: 'PIE',
    title: 'Despesas do mês por categoria (top 8)',
    domain: { sheet: SHEET.categoryReport, rect: rect(CATV.headerRow, t.expense, first + 7, t.expense) },
    series: [{ sheet: SHEET.categoryReport, rect: rect(CATV.headerRow, t.expense + 1, first + 7, t.expense + 1) }],
    anchor: { row: CATV.headerRow + 1, col: 14 },
    width: 480,
    height: 300,
  })
  return v
}

// ---------------------------------------------------------------------------
// Faturas
// ---------------------------------------------------------------------------

/**
 * UM bloco de faturas que lê o cartão escolhido em `B1` (lista suspensa), mais
 * uma tabela resumo de TODOS os cartões à direita. Cartão novo aparece sozinho:
 * a lista e o resumo vêm de `Contas` por FILTER, sem reinstalar.
 *
 * O bloco reflete `src/domain/card.ts`; o resumo usa uma regra equivalente mais
 * simples (ver `docs/sheets.md`), também conferida por `verify:sheet`.
 */
export function buildStatementsView(selectedCard: string | null, rows: number = FAT.rows): ViewSpec {
  const v = baseView(SHEET.statements, { red: 0.6, green: 0.2, blue: 0.5 })
  const g = v.grid
  const k = FAT.col
  const S = FAT.summary
  const sc = (off: number) => S.firstCol + off
  const nameCol = columnLetter(sc(S.col.name) - 1)
  const listRange = `$${nameCol}$${S.firstRow}:$${nameCol}$${S.firstRow + S.rows - 1}`

  g.set(1, 1, 'Cartão')
  g.set(1, 2, selectedCard ?? `=IFERROR(INDEX(${listRange};1);"")`)
  v.inputs.push(rect(1, 2))
  v.labels.push(rect(1, 1))
  v.validations.push({ rect: rect(1, 2), sourceRange: ref(SHEET.statements, listRange) })
  g.set(1, 4, `Mostra as ${rows} faturas mais recentes. As mais antigas saem da tela; os lançamentos continuam na base.`)
  v.muted.push(rect(1, 4))

  // ---- bloco do cartão escolhido (colunas A..I) --------------------------------
  const at = (off: number, row: number) => addr(row, 1 + off)
  const abs = (off: number, row: number) => absAddr(row, 1 + off)
  const name = FAT.selector.replace(/^([A-Z]+)(\d+)$/, '$$$1$$$2') // $B$1
  const closing = abs(1, 2)
  const due = abs(3, 2)
  const payments = abs(1, 3)
  const last = FAT.firstRow + rows - 1

  g.set(2, 1, 'Fecha dia').set(2, 2, `=IFERROR(INDEX(${ac('closingDay')};MATCH(${name};${ac('name')};0));"")`)
  g.set(2, 3, 'Vence dia').set(2, 4, `=IFERROR(INDEX(${ac('dueDay')};MATCH(${name};${ac('name')};0));"")`)
  g.set(3, 1, 'Pagamentos feitos').set(3, 2, `=${sumTx({ kind: KIND_LABEL.transfer, toAccount: name })}`)

  // Primeira/última compra — MINIFS/MAXIFS dão 0 sem correspondência, então os auxiliares ficam à vista.
  const dateWhere = (kind: string, fn: 'MINIFS' | 'MAXIFS') =>
    `=${fn}(${tx('date')};${tx('account')};${name};${tx('kind')};"${kind}";${tx('deleted')};${NOT_TRUE})`
  g.set(4, 1, 'aux: 1ª despesa').set(4, 2, dateWhere(KIND_LABEL.expense, 'MINIFS'))
  g.set(4, 3, 'aux: 1ª receita').set(4, 4, dateWhere(KIND_LABEL.income, 'MINIFS'))
  g.set(4, 5, 'aux: últ. despesa').set(4, 6, dateWhere(KIND_LABEL.expense, 'MAXIFS'))
  g.set(4, 7, 'aux: últ. receita').set(4, 8, dateWhere(KIND_LABEL.income, 'MAXIFS'))
  const minD = abs(1, 4), minR = abs(3, 4), maxD = abs(5, 4), maxR = abs(7, 4)
  g.set(3, 3, 'Primeira compra').set(3, 4, `=IF(AND(${minD}=0;${minR}=0);"";MIN(IF(${minD}=0;${minR};${minD});IF(${minR}=0;${minD};${minR})))`)
  g.set(3, 5, 'Última compra').set(3, 6, `=IF(AND(${maxD}=0;${maxR}=0);"";MAX(${maxD};${maxR}))`)

  // Mês da fatura em que uma data cai: compra NO dia do fechamento vai para a PRÓXIMA.
  const stmtMonth = (d: string) =>
    `IF(DAY(${d})<MIN(${closing};DAY(EOMONTH(${d};0)));${firstOfMonth(d)};EDATE(${firstOfMonth(d)};1))`
  g.set(3, 7, 'Última fatura').set(3, 8, `=IF(${abs(5, 3)}="";"";${stmtMonth(abs(5, 3))})`)
  const lastMonth = abs(7, 3)

  ;['Fatura', 'Fecha em', 'Vence em', 'Total', 'Pago', 'Em aberto', 'Situação', 'aux: fecha. anterior', 'aux: a pagar acum.'].forEach((h, i) => g.set(FAT.headerRow, 1 + i, h))

  // Semente do abatimento: o que as faturas ANTERIORES à janela somam (despesas − estornos antes do fechamento
  // anterior à 1ª linha). Os pagamentos abatem das mais antigas primeiro, então elas consomem pagamento antes da janela.
  // Mesma regra do resumo (soma líquida); só difere do FIFO exato se existir fatura inteira de estorno.
  const seed = abs(8, 4)
  const firstClose = abs(k.prevClose, FAT.firstRow)
  g.set(3, 9, 'aux: antes da janela')
  g.set(
    4,
    9,
    `=IF(${abs(0, FAT.firstRow)}="";0;IF(${abs(0, FAT.firstRow)}>${stmtMonth(abs(3, 3))};` +
      `ROUND(MAX(0;${sumTx({ kind: KIND_LABEL.expense, account: name, before: firstClose })}-${sumTx({ kind: KIND_LABEL.income, account: name, before: firstClose })});2);0))`,
  )

  for (let r = FAT.firstRow; r <= last; r++) {
    const m = at(k.month, r)
    const prev = r === FAT.firstRow ? '' : at(k.month, r - 1)
    // JANELA: as `rows` faturas mais recentes. Se houver mais que isso, a primeira linha sobe para
    // (última fatura − rows + 1) e as mais antigas saem da TELA (nada se perde: a fatura é só um resumo).
    g.set(r, 1 + k.month, r === FAT.firstRow
      ? `=IF(${abs(3, 3)}="";"";MAX(${stmtMonth(abs(3, 3))};EDATE(${lastMonth};-${rows - 1})))`
      : `=IF(${prev}="";"";IF(EDATE(${prev};1)>${lastMonth};"";EDATE(${prev};1)))`)
    const day = (d: string, cfg: string) => `DATE(YEAR(${d});MONTH(${d});MIN(${cfg};DAY(EOMONTH(${d};0))))`
    g.set(r, 1 + k.closes, `=IF(${m}="";"";${day(m, closing)})`)
    const dueMonth = `IF(${due}>${closing};${m};EDATE(${m};1))`
    g.set(r, 1 + k.due, `=IF(${m}="";"";${day(dueMonth, due)})`)
    g.set(r, 1 + k.prevClose, `=IF(${m}="";"";${day(`EDATE(${m};-1)`, closing)})`)
    const range = { account: name, from: at(k.prevClose, r), before: at(k.closes, r) }
    g.set(r, 1 + k.total, `=IF(${m}="";"";ROUND(${sumTx({ kind: KIND_LABEL.expense, ...range })}-${sumTx({ kind: KIND_LABEL.income, ...range })};2))`)
    const total = at(k.total, r)
    // O que vem antes da primeira linha é a SEMENTE (faturas que saíram da janela), não o cabeçalho.
    const before = r === FAT.firstRow ? `N(${seed})` : `N(${at(k.cumulative, r - 1)})`
    g.set(r, 1 + k.cumulative, `=IF(${m}="";"";ROUND(${before}+MAX(${total};0);2))`)
    const free = `ROUND(MAX(0;${payments}-${before});2)`
    // Pagamento abate da fatura mais antiga; o que sobra no fim fica de crédito na última.
    g.set(r, 1 + k.paid, `=IF(${m}="";"";IF(${at(k.month, r + 1)}="";${free};MIN(MAX(${total};0);${free})))`)
    g.set(r, 1 + k.open, `=IF(${m}="";"";ROUND(${total}-${at(k.paid, r)};2))`)
    g.set(r, 1 + k.status, `=IF(${m}="";"";IF(${total}=0;"—";IF(${at(k.paid, r)}>=${total};"Paga";IF(${at(k.paid, r)}>0;"Parcial";"Aberta"))))`)
  }

  // ---- resumo de TODOS os cartões (colunas L..R) ----------------------------------
  g.set(S.headerRow - 1, sc(0), 'Todos os cartões de crédito')
  ;['Cartão', 'Fecha dia', 'Vence dia', 'Último fechamento', 'Vence em', 'Fatura fechada a pagar', 'Em andamento (até hoje)'].forEach((h, i) => g.set(S.headerRow, sc(i), h))
  g.set(S.firstRow, sc(S.col.name), `=IFERROR(ARRAY_CONSTRAIN(FILTER(${ac('name')};${ac('kind')}="${ACCOUNT_KIND_LABEL.credit_card}";${ac('archived')}<>TRUE);${S.rows};1);"")`)

  const eomToday = 'DAY(EOMONTH(TODAY();0))'
  const prevMonth = `EDATE(${TODAY_MONTH};-1)`
  for (let r = S.firstRow; r < S.firstRow + S.rows; r++) {
    const nm = `$${nameCol}${r}`
    const cell = (off: number) => `$${columnLetter(sc(off) - 1)}${r}`
    const close = cell(S.col.closing)
    const dueDay = cell(S.col.due)
    const lastClose = cell(S.col.lastClosing)
    g.set(r, sc(S.col.closing), `=IF(${nm}="";"";IFERROR(INDEX(${ac('closingDay')};MATCH(${nm};${ac('name')};0));""))`)
    g.set(r, sc(S.col.due), `=IF(${nm}="";"";IFERROR(INDEX(${ac('dueDay')};MATCH(${nm};${ac('name')};0));""))`)
    // Fechamento mais recente que já passou (no dia do fechamento a fatura já fechou).
    g.set(
      r,
      sc(S.col.lastClosing),
      `=IF(${nm}="";"";IF(DAY(TODAY())>=MIN(${close};${eomToday});` +
        `DATE(YEAR(TODAY());MONTH(TODAY());MIN(${close};${eomToday}));` +
        `DATE(YEAR(${prevMonth});MONTH(${prevMonth});MIN(${close};DAY(EOMONTH(${prevMonth};0))))))`,
    )
    const dueBase = `IF(${dueDay}>${close};${lastClose};EDATE(${lastClose};1))`
    g.set(r, sc(S.col.dueOfLast), `=IF(${nm}="";"";DATE(YEAR(${dueBase});MONTH(${dueBase});MIN(${dueDay};DAY(EOMONTH(${dueBase};0)))))`)
    // Faturas fechadas: tudo antes do último fechamento, menos os pagamentos (que abatem das mais antigas).
    const closed = `${sumTx({ kind: KIND_LABEL.expense, account: nm, before: lastClose })}-${sumTx({ kind: KIND_LABEL.income, account: nm, before: lastClose })}-${sumTx({ kind: KIND_LABEL.transfer, toAccount: nm })}`
    g.set(r, sc(S.col.closedUnpaid), `=IF(${nm}="";"";ROUND(MAX(0;${closed});2))`)
    const running = { account: nm, from: lastClose, upTo: 'TODAY()' }
    g.set(r, sc(S.col.inProgress), `=IF(${nm}="";"";ROUND(${sumTx({ kind: KIND_LABEL.expense, ...running })}-${sumTx({ kind: KIND_LABEL.income, ...running })};2))`)
  }

  const sFirst = S.firstRow
  const sLast = S.firstRow + S.rows - 1
  v.formats.push(
    { rect: rect(2, 2, 2, 2), format: 'integer' },
    { rect: rect(2, 4, 2, 4), format: 'integer' },
    { rect: rect(3, 2, 3, 2), format: 'brl' },
    { rect: rect(3, 4, 3, 4), format: 'date' },
    { rect: rect(3, 6, 3, 6), format: 'date' },
    { rect: rect(3, 8, 3, 8), format: 'month' },
    { rect: rect(4, 2, 4, 2), format: 'dateOrBlank' },
    { rect: rect(4, 4, 4, 4), format: 'dateOrBlank' },
    { rect: rect(4, 6, 4, 6), format: 'dateOrBlank' },
    { rect: rect(4, 8, 4, 8), format: 'dateOrBlank' },
    { rect: rect(4, 9, 4, 9), format: 'brl' },
    { rect: rect(FAT.firstRow, 1 + k.month, last, 1 + k.month), format: 'month' },
    { rect: rect(FAT.firstRow, 1 + k.closes, last, 1 + k.due), format: 'date' },
    { rect: rect(FAT.firstRow, 1 + k.total, last, 1 + k.open), format: 'brl' },
    { rect: rect(FAT.firstRow, 1 + k.prevClose, last, 1 + k.prevClose), format: 'date' },
    { rect: rect(FAT.firstRow, 1 + k.cumulative, last, 1 + k.cumulative), format: 'brl' },
    { rect: rect(sFirst, sc(S.col.closing), sLast, sc(S.col.due)), format: 'integer' },
    { rect: rect(sFirst, sc(S.col.lastClosing), sLast, sc(S.col.dueOfLast)), format: 'date' },
    { rect: rect(sFirst, sc(S.col.closedUnpaid), sLast, sc(S.col.inProgress)), format: 'brl' },
  )
  v.headers.push(rect(FAT.headerRow, 1, FAT.headerRow, 1 + k.cumulative), rect(S.headerRow, sc(0), S.headerRow, sc(S.col.inProgress)))
  v.labels.push(rect(2, 1), rect(2, 3), rect(3, 1), rect(3, 3), rect(3, 5), rect(3, 7), rect(S.headerRow - 1, sc(0)))
  v.muted.push(rect(3, 9), rect(4, 1, 4, 9), rect(FAT.headerRow, 1 + k.prevClose, last, 1 + k.cumulative))
  v.widths = [150, 150, 110, 110, 120, 110, 100, 130, 130, 24, 24, 250, 80, 80, 130, 110, 160, 170]
  v.frozenRows = FAT.headerRow
  return v
}

// ---------------------------------------------------------------------------
// Painel
// ---------------------------------------------------------------------------

export function buildDashboardView(monthSelection: number | null): ViewSpec {
  const v = baseView(SHEET.dashboard, { red: 0.15, green: 0.25, blue: 0.5 })
  const g = v.grid
  const month = absAddr(3, 2)
  const R = DASH.rows
  const balRange = (col: number) => ref(SHEET.balances, `$${columnLetter(col - 1)}$${BAL.firstRow}:$${columnLetter(col - 1)}$${BAL.lastRow}`)
  const monthOf = { from: month, before: `EDATE(${month};1)`, reportable: true }
  const prevMonth = { from: `EDATE(${month};-1)`, before: month, reportable: true }

  g.set(1, 1, 'Painel')
  g.set(2, 1, 'Hoje').set(2, 2, '=TODAY()')
  g.set(3, 1, 'Mês analisado').set(3, 2, monthSelection ?? `=${TODAY_MONTH}`)
  v.inputs.push(rect(3, 2))

  g.set(5, 1, 'Resumo do mês').set(5, 2, 'Valor')
  g.set(R.income, 1, 'Receitas').set(R.income, 2, `=${sumTx({ kind: KIND_LABEL.income, ...monthOf })}`)
  g.set(R.expense, 1, 'Despesas').set(R.expense, 2, `=${sumTx({ kind: KIND_LABEL.expense, ...monthOf })}`)
  g.set(R.result, 1, 'Resultado do mês').set(R.result, 2, `=ROUND(B${R.income}-B${R.expense};2)`)
  g.set(R.savings, 1, 'Taxa de poupança').set(R.savings, 2, `=IF(B${R.income}=0;"";B${R.result}/B${R.income})`)
  g.set(R.expenseDelta, 1, 'Despesas vs. mês anterior').set(R.expenseDelta, 2, `=IF(${sumTx({ kind: KIND_LABEL.expense, ...prevMonth })}=0;"";B${R.expense}/${sumTx({ kind: KIND_LABEL.expense, ...prevMonth })}-1)`)
  g.set(R.netWorth, 1, 'Patrimônio líquido (hoje)').set(R.netWorth, 2, `=${ref(SHEET.balances, BAL.netWorth)}`)
  g.set(R.cardDebt, 1, 'Dívida em cartões (hoje)').set(R.cardDebt, 2, `=ROUND(-SUMIF(${balRange(BAL.col.kind)};"${ACCOUNT_KIND_LABEL.credit_card}";${balRange(BAL.col.today)});2)`)

  g.set(14, 1, 'Saldo por tipo de conta (hoje)').set(14, 2, 'Saldo')
  const kinds = ['account', 'cash', 'savings', 'investment', 'credit_card'] as const
  kinds.forEach((kind, i) => {
    const r = DASH.typeFirstRow + i
    g.set(r, 1, ACCOUNT_KIND_LABEL[kind]).set(r, 2, `=ROUND(SUMIF(${balRange(BAL.col.kind)};A${r};${balRange(BAL.col.today)});2)`)
  })
  const otherRow = DASH.typeFirstRow + kinds.length
  g.set(otherRow, 1, 'Outros').set(otherRow, 2, `=ROUND(B${R.netWorth}-SUM(B${DASH.typeFirstRow}:B${otherRow - 1});2)`)

  // Todos os cartões de crédito ativos — vêm do resumo da aba Faturas, que se atualiza sozinho.
  const S = FAT.summary
  g.set(DASH.cardsHeaderRow, 1, 'Cartões de crédito').set(DASH.cardsHeaderRow, 2, 'A pagar (fechada)').set(DASH.cardsHeaderRow, 3, 'Vence em').set(DASH.cardsHeaderRow, 4, 'Em andamento')
  for (let i = 0; i < S.rows; i++) {
    const r = DASH.cardsFirstRow + i
    const from = (off: number) => ref(SHEET.statements, absAddr(S.firstRow + i, S.firstCol + off))
    g.set(r, 1, `=IF(${from(S.col.name)}="";"";${from(S.col.name)})`)
    g.set(r, 2, `=IF($A${r}="";"";${from(S.col.closedUnpaid)})`)
    g.set(r, 3, `=IF($A${r}="";"";IF(${from(S.col.closedUnpaid)}=0;"—";${from(S.col.dueOfLast)}))`)
    g.set(r, 4, `=IF($A${r}="";"";${from(S.col.inProgress)})`)
  }
  const cardsLast = DASH.cardsFirstRow + S.rows - 1

  v.formats.push(
    { rect: rect(2, 2), format: 'date' },
    { rect: rect(3, 2), format: 'month' },
    { rect: rect(R.income, 2, R.result, 2), format: 'brl' },
    { rect: rect(R.savings, 2, R.expenseDelta, 2), format: 'percent' },
    { rect: rect(R.netWorth, 2, R.cardDebt, 2), format: 'brl' },
    { rect: rect(DASH.typeFirstRow, 2, otherRow, 2), format: 'brl' },
    { rect: rect(DASH.cardsFirstRow, 2, cardsLast, 2), format: 'brl' },
    { rect: rect(DASH.cardsFirstRow, 3, cardsLast, 3), format: 'date' },
    { rect: rect(DASH.cardsFirstRow, 4, cardsLast, 4), format: 'brl' },
  )
  v.headers.push(rect(5, 1, 5, 2), rect(14, 1, 14, 2), rect(DASH.cardsHeaderRow, 1, DASH.cardsHeaderRow, 4))
  v.titles.push(rect(1, 1))
  v.labels.push(rect(2, 1), rect(3, 1))
  v.widths = [250, 140, 130, 130, 24, ...Array<number>(DASH.chartColumns).fill(DASH.chartColumnWidth)]
  v.frozenRows = 0 // ver o aviso sobre gráficos em linhas congeladas, acima
  v.validations.push({ rect: rect(3, 2), sourceRange: ref(SHEET.flow, `$A$${FLOW.firstRow}:$A$${FLOW.lastRow}`) })

  const flowCol = (from: number, to: number, c: number) => rect(from, c, to, c)
  // A fonte começa no CABEÇALHO: é dele que a legenda tira o nome de cada série.
  const realized = { from: FLOW.headerRow, to: FLOW.currentRow }
  const cols = FLOW.col
  v.charts.push(
    {
      type: 'COLUMN',
      title: 'Receitas x Despesas (últimos 18 meses)',
      domain: { sheet: SHEET.flow, rect: flowCol(realized.from, realized.to, cols.month) },
      series: [
        { sheet: SHEET.flow, rect: flowCol(realized.from, realized.to, cols.income), color: COLORS.green },
        { sheet: SHEET.flow, rect: flowCol(realized.from, realized.to, cols.expense), color: COLORS.red },
      ],
      anchor: { row: 1, col: DASH.charts.barCol },
      width: 560,
      height: 290,
    },
    {
      type: 'PIE',
      title: 'Despesas do mês por categoria',
      domain: { sheet: SHEET.categoryReport, rect: rect(CATV.headerRow, CATV.tables.expense, CATV.firstRow + 7, CATV.tables.expense) },
      series: [{ sheet: SHEET.categoryReport, rect: rect(CATV.headerRow, CATV.tables.expense + 1, CATV.firstRow + 7, CATV.tables.expense + 1) }],
      anchor: { row: 1, col: DASH.charts.pieCol },
      width: 480,
      height: 290,
    },
    {
      type: 'LINE',
      title: 'Patrimônio líquido (fim de cada mês)',
      domain: { sheet: SHEET.flow, rect: flowCol(FLOW.headerRow, FLOW.currentRow, cols.month) },
      series: [{ sheet: SHEET.flow, rect: flowCol(FLOW.headerRow, FLOW.currentRow, cols.netWorth), color: COLORS.blue }],
      anchor: { row: DASH.charts.lineRow, col: DASH.charts.barCol },
      width: 1060,
      height: 290,
    },
  )
  return v
}

/** Escolhas do usuário que sobrevivem à reinstalação (células de entrada). */
export interface ViewSelections {
  /** Mês do Painel (serial do Sheets) — `null` = mês corrente. */
  month: number | null
  /** Cartão da aba Faturas — `null` = o primeiro da lista. */
  card: string | null
}

/** Todas as views, na ordem em que o instalador as escreve (Painel por último: depende das outras). */
export function buildViews(selections: ViewSelections, options: { statementRows?: number } = {}): ViewSpec[] {
  return [buildFlowView(), buildBalancesView(), buildCategoryView(), buildStatementsView(selections.card, options.statementRows), buildDashboardView(selections.month)]
}
