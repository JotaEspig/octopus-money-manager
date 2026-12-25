/**
 * CONTRATO DA PLANILHA — fonte única de verdade sobre a estrutura do Sheets.
 *
 * Nomes de aba, ordem das colunas, fórmulas derivadas e formatos moram aqui.
 * Nenhum outro módulo pode ter um "A2:J" solto.
 *
 * Mudou posição ou significado de coluna numa aba de DADOS? Suba
 * `SCHEMA_VERSION` E registre a migração (regra do `CLAUDE.md`). Coluna nova
 * no FIM é aditiva e segura.
 *
 * Diferença em relação ao Octopus Investments: aqui a planilha também é
 * EDITADA À MÃO. Por isso as colunas de referência (Conta, Categoria) guardam
 * o NOME que a pessoa digita, não um id; o `codec.ts` resolve nomes → ids.
 */

import type { AccountKind, RecurrenceFrequency, TransactionKind } from '@/domain/types'

export const SCHEMA_VERSION = 1

export const SPREADSHEET_LOCALE = 'pt_BR'

/**
 * Rótulos em português porque é o que se lê dentro da planilha. 👁️ marca abas
 * que revelam valores em texto claro (mesma convenção do Octopus).
 * `Config` não leva emoji: é lida ANTES de qualquer migração para descobrir a
 * versão, então o nome dela nunca pode mudar.
 */
export const SHEET = {
  transactions: '👁️ Lançamentos',
  accounts: 'Contas',
  categories: 'Categorias',
  recurrences: 'Recorrências',
  config: 'Config',
  // Abas de APRESENTAÇÃO: só fórmula, reconstruídas inteiras pelo instalador.
  dashboard: 'Painel',
  flow: 'Fluxo mensal',
  categoryReport: 'Por categoria',
  balances: 'Saldos',
  statements: 'Faturas',
} as const

/** Ordem das abas na planilha: o que se olha primeiro, depois a base de dados. */
export const SHEET_ORDER: string[] = [
  SHEET.dashboard,
  SHEET.flow,
  SHEET.categoryReport,
  SHEET.balances,
  SHEET.statements,
  SHEET.transactions,
  SHEET.accounts,
  SHEET.categories,
  SHEET.recurrences,
  SHEET.config,
]

/** Chave em `Config` com a versão do schema. */
export const SCHEMA_VERSION_KEY = 'schema_version'

// ---------------------------------------------------------------------------
// Vocabulário das listas suspensas (o que a pessoa vê e digita)
// ---------------------------------------------------------------------------

export const KIND_LABEL: Record<TransactionKind, string> = {
  income: 'Receita',
  expense: 'Despesa',
  transfer: 'Transferência',
  adjustment: 'Ajuste',
}

export const ACCOUNT_KIND_LABEL: Record<AccountKind, string> = {
  cash: 'Dinheiro',
  account: 'Conta corrente',
  credit_card: 'Cartão de crédito',
  debit_card: 'Cartão de débito',
  savings: 'Poupança/Reserva',
  loan: 'Empréstimo',
  prepaid: 'Pré-pago',
  investment: 'Investimento',
  overdraft: 'Cheque especial',
  insurance: 'Seguro',
  other: 'Outros',
}

export const FREQUENCY_LABEL: Record<RecurrenceFrequency, string> = {
  monthly: 'Mensal',
  unknown: 'Desconhecida',
}

/** Rótulo → chave, para ler o que a pessoa digitou (sem diferenciar caixa/acento). */
export function labelLookup<K extends string>(labels: Record<K, string>): Map<string, K> {
  return new Map((Object.entries(labels) as [K, string][]).map(([k, v]) => [normalizeLabel(v), k]))
}

export function normalizeLabel(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase()
}

// ---------------------------------------------------------------------------
// Formatos
// ---------------------------------------------------------------------------

export type ColumnFormat = 'text' | 'date' | 'integer' | 'brl' | 'boolean'

export const NUMBER_FORMAT: Record<ColumnFormat, { type: string; pattern: string } | null> = {
  text: null,
  boolean: null,
  date: { type: 'DATE', pattern: 'dd/mm/yyyy' },
  integer: { type: 'NUMBER', pattern: '0' },
  brl: { type: 'CURRENCY', pattern: '"R$" #,##0.00' },
}

// ---------------------------------------------------------------------------
// Abas de dados
// ---------------------------------------------------------------------------

export interface ColumnSpec {
  key: string
  header: string
  format?: ColumnFormat
  width?: number
  /**
   * Coluna derivada: o cabeçalho É uma fórmula que preenche a coluna inteira
   * (ARRAYFORMULA). O código nunca escreve nestas colunas.
   */
  arrayFormula?: string
}

export interface DataSheetSpec {
  title: string
  columns: ColumnSpec[]
  /** Colunas que o código escreve — sempre o prefixo contíguo, antes das derivadas. */
  writableColumns: number
}

/** 0 → A, 25 → Z, 26 → AA. */
export function columnLetter(index: number): string {
  let n = index + 1
  let out = ''
  while (n > 0) {
    const r = (n - 1) % 26
    out = String.fromCharCode(65 + r) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}

export function columnIndex(spec: DataSheetSpec, key: string): number {
  const i = spec.columns.findIndex((c) => c.key === key)
  if (i < 0) throw new Error(`Coluna "${key}" não existe em "${spec.title}"`)
  return i
}

/** Intervalo aberto da coluna (`$B$2:$B`) — nunca feche em número de linha. */
export function openColumn(spec: DataSheetSpec, key: string): string {
  const l = columnLetter(columnIndex(spec, key))
  return `$${l}$2:$${l}`
}

/** Todas as colunas escritas pelo código, do cabeçalho à última linha (`A:R`). */
export function writableRange(spec: DataSheetSpec): string {
  return `A:${columnLetter(spec.writableColumns - 1)}`
}

/** `'Nome com espaço'!A:R`. */
export function ref(sheet: string, range: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(sheet) ? `${sheet}!${range}` : `'${sheet}'!${range}`
}

const TRANSACTION_COLUMNS: ColumnSpec[] = [
  { key: 'id', header: 'ID', width: 190 },
  { key: 'date', header: 'Data', format: 'date', width: 100 },
  { key: 'kind', header: 'Tipo', width: 110 },
  { key: 'account', header: 'Conta', width: 200 },
  { key: 'toAccount', header: 'Conta destino', width: 200 },
  { key: 'category', header: 'Categoria', width: 150 },
  { key: 'subcategory', header: 'Subcategoria', width: 150 },
  { key: 'amount', header: 'Valor', format: 'brl', width: 110 },
  { key: 'description', header: 'Descrição', width: 240 },
  { key: 'tags', header: 'Tags', width: 140 },
  // Duas colunas numéricas, NUNCA "2/5": o Sheets lê isso como 2 de maio.
  { key: 'installmentNumber', header: 'Parcela', format: 'integer', width: 70 },
  { key: 'installmentTotal', header: 'Total de parcelas', format: 'integer', width: 90 },
  { key: 'installmentGroup', header: 'Grupo da parcela', width: 190 },
  { key: 'recurrenceId', header: 'Recorrência', width: 190 },
  { key: 'excludeFromReports', header: 'Fora dos relatórios', format: 'boolean', width: 110 },
  { key: 'sourceUids', header: 'Origem', width: 190 },
  // Carimbo de máquina em UTC ISO 8601 — texto, onde fuso ambíguo custa caro.
  { key: 'updatedAt', header: 'Atualizado em', width: 170 },
  { key: 'deleted', header: 'Excluído', format: 'boolean', width: 80 },
]

const TX_WRITABLE = TRANSACTION_COLUMNS.length
const txCol = (key: string) => {
  const i = TRANSACTION_COLUMNS.findIndex((c) => c.key === key)
  return `$${columnLetter(i)}$2:$${columnLetter(i)}`
}

/**
 * Livro-razão. Saldo, fatura e posição são PROJEÇÕES desta aba, nunca campos
 * guardados. Linha digitada à mão fica sem `ID`/`Atualizado em` até o
 * Apps Script (`onEdit`) preenchê-los.
 *
 * `Mês` usa `YEAR&"-"&TEXT(MONTH;"00")` e não `TEXT(data;"yyyy-mm")`: os
 * códigos de formato de data mudam com o locale (em pt_BR é `aaaa-mm`).
 */
export const TRANSACTIONS_SHEET: DataSheetSpec = {
  title: SHEET.transactions,
  writableColumns: TX_WRITABLE,
  columns: [
    ...TRANSACTION_COLUMNS,
    {
      key: 'month',
      header: 'Mês',
      width: 80,
      arrayFormula:
        `={"Mês"; ARRAYFORMULA(IF(${txCol('id')}="";"";IF(${txCol('date')}="";"";` +
        `YEAR(${txCol('date')})&"-"&TEXT(MONTH(${txCol('date')});"00"))))}`,
    },
    {
      key: 'signedAmount',
      header: 'Valor assinado',
      format: 'brl',
      width: 120,
      // Transferência não é renda nem gasto (0); excluído e "fora dos relatórios" também não contam.
      arrayFormula:
        `={"Valor assinado"; ARRAYFORMULA(IF(${txCol('id')}="";"";` +
        `IF((${txCol('deleted')}=TRUE)+(${txCol('excludeFromReports')}=TRUE);0;` +
        `IF(${txCol('kind')}="${KIND_LABEL.expense}";-${txCol('amount')};` +
        `IF(${txCol('kind')}="${KIND_LABEL.transfer}";0;${txCol('amount')})))))}`,
    },
  ],
}

export const ACCOUNTS_SHEET: DataSheetSpec = {
  title: SHEET.accounts,
  writableColumns: 10,
  columns: [
    { key: 'id', header: 'ID', width: 190 },
    { key: 'name', header: 'Nome', width: 220 },
    { key: 'group', header: 'Grupo', width: 140 },
    { key: 'kind', header: 'Tipo', width: 140 },
    { key: 'closingDay', header: 'Fecha dia', format: 'integer', width: 80 },
    { key: 'dueDay', header: 'Vence dia', format: 'integer', width: 80 },
    { key: 'linkedAccount', header: 'Débito em', width: 200 },
    { key: 'currency', header: 'Moeda', width: 70 },
    { key: 'order', header: 'Ordem', format: 'integer', width: 70 },
    { key: 'archived', header: 'Arquivada', format: 'boolean', width: 90 },
  ],
}

export const CATEGORIES_SHEET: DataSheetSpec = {
  title: SHEET.categories,
  writableColumns: 6,
  columns: [
    { key: 'id', header: 'ID', width: 190 },
    { key: 'name', header: 'Nome', width: 200 },
    { key: 'type', header: 'Tipo', width: 100 },
    { key: 'parent', header: 'Categoria pai', width: 200 },
    { key: 'order', header: 'Ordem', format: 'integer', width: 70 },
    { key: 'archived', header: 'Arquivada', format: 'boolean', width: 90 },
  ],
}

export const RECURRENCES_SHEET: DataSheetSpec = {
  title: SHEET.recurrences,
  writableColumns: 13,
  columns: [
    { key: 'id', header: 'ID', width: 190 },
    { key: 'kind', header: 'Tipo', width: 110 },
    { key: 'frequency', header: 'Frequência', width: 100 },
    { key: 'account', header: 'Conta', width: 200 },
    { key: 'toAccount', header: 'Conta destino', width: 200 },
    { key: 'category', header: 'Categoria', width: 150 },
    { key: 'subcategory', header: 'Subcategoria', width: 150 },
    { key: 'amount', header: 'Valor', format: 'brl', width: 110 },
    { key: 'description', header: 'Descrição', width: 240 },
    { key: 'nextDate', header: 'Próxima data', format: 'date', width: 110 },
    { key: 'endDate', header: 'Termina em', format: 'date', width: 110 },
    { key: 'active', header: 'Ativa', format: 'boolean', width: 70 },
    { key: 'updatedAt', header: 'Atualizado em', width: 170 },
  ],
}

export const CONFIG_SHEET: DataSheetSpec = {
  title: SHEET.config,
  writableColumns: 3,
  columns: [
    { key: 'key', header: 'Chave', width: 200 },
    { key: 'value', header: 'Valor', width: 160 },
    { key: 'description', header: 'Descrição', width: 420 },
  ],
}

export const DATA_SHEETS: DataSheetSpec[] = [
  TRANSACTIONS_SHEET,
  ACCOUNTS_SHEET,
  CATEGORIES_SHEET,
  RECURRENCES_SHEET,
  CONFIG_SHEET,
]

// ---------------------------------------------------------------------------
// Listas suspensas (validação de dados)
// ---------------------------------------------------------------------------

/** `list`: valores fixos, recusa o resto. `names`: nomes já cadastrados, só avisa. */
export type Validation = { list: string[] } | { names: 'accounts' | 'categories' }

const KIND_VALUES = Object.values(KIND_LABEL)

export const VALIDATIONS: Record<string, Record<string, Validation>> = {
  [SHEET.transactions]: {
    kind: { list: KIND_VALUES },
    account: { names: 'accounts' },
    toAccount: { names: 'accounts' },
    category: { names: 'categories' },
    subcategory: { names: 'categories' },
  },
  [SHEET.accounts]: {
    kind: { list: Object.values(ACCOUNT_KIND_LABEL) },
    linkedAccount: { names: 'accounts' },
  },
  [SHEET.categories]: {
    type: { list: ['Receita', 'Despesa'] },
    parent: { names: 'categories' },
  },
  [SHEET.recurrences]: {
    kind: { list: KIND_VALUES.filter((v) => v !== KIND_LABEL.adjustment) },
    frequency: { list: Object.values(FREQUENCY_LABEL) },
    account: { names: 'accounts' },
    toAccount: { names: 'accounts' },
    category: { names: 'categories' },
    subcategory: { names: 'categories' },
  },
}

/** Onde cada lista de nomes vive — fonte das listas suspensas. */
export function namesRange(which: 'accounts' | 'categories'): string {
  const spec = which === 'accounts' ? ACCOUNTS_SHEET : CATEGORIES_SHEET
  return `=${ref(spec.title, openColumn(spec, 'name'))}`
}
