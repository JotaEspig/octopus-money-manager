import type { Account, Category, Recurrence, Transaction } from '@/domain/types'
import { call, readValues, type SheetsContext } from './client'
import {
  decodeAccount,
  decodeCategory,
  decodeRecurrence,
  decodeTransaction,
  isBlankRow,
  type Cell,
  type Decoded,
  type RawRow,
} from './codec'
import {
  ACCOUNTS_SHEET,
  CATEGORIES_SHEET,
  RECURRENCES_SHEET,
  TRANSACTIONS_SHEET,
  columnIndex,
  columnLetter,
  ref,
  type DataSheetSpec,
} from './schema'

/** Um problema numa linha da planilha — mostrado ao usuário, nunca engolido. */
export interface RowIssue {
  sheet: string
  /** Número da linha na planilha (1 = cabeçalho). */
  row: number
  messages: string[]
}

export interface SheetData {
  accounts: Account[]
  categories: Category[]
  transactions: Transaction[]
  recurrences: Recurrence[]
  /** Ids de contas/categorias arquivadas (continuam valendo para lançamentos antigos). */
  archivedAccountIds: Set<string>
  /** Categorias arquivadas: somem das listas de escolha, mas continuam valendo em lançamentos antigos. */
  archivedCategoryIds: Set<string>
  /** Recorrências desativadas (`Ativa` desmarcada): o Apps Script não gera mais ocorrências. */
  inactiveRecurrenceIds: Set<string>
  /** `Atualizado em` de cada lançamento/recorrência, por id — base da detecção de edição concorrente. */
  stamps: Map<string, string>
  issues: RowIssue[]
}

const blank = (c: unknown) => c === undefined || c === null || String(c).trim() === ''

/** Lê as quatro abas de dados em UMA chamada e decodifica. Nunca lança por linha ruim. */
export async function readAll(ctx: SheetsContext): Promise<SheetData> {
  const specs = [ACCOUNTS_SHEET, CATEGORIES_SHEET, TRANSACTIONS_SHEET, RECURRENCES_SHEET]
  const res = await call(() =>
    ctx.api.spreadsheets.values.batchGet({
      spreadsheetId: ctx.spreadsheetId,
      ranges: specs.map((s) => ref(s.title, `A2:${columnLetter(s.writableColumns - 1)}`)),
      valueRenderOption: 'UNFORMATTED_VALUE',
    }),
  )
  const raw = new Map(specs.map((s, i) => [s.title, (res.data.valueRanges?.[i]?.values ?? []) as unknown[][]]))
  const issues: RowIssue[] = []
  const stamps = new Map<string, string>()

  /** Decodifica as linhas, ignora brancas, denuncia erro e ID duplicado. */
  function decodeSheet<T extends { id: string }>(
    spec: DataSheetSpec,
    decode: (row: RawRow) => Decoded<T>,
    only?: (row: RawRow) => boolean,
  ): { items: T[]; inactive: Set<string>; position: Map<string, number> } {
    const items: T[] = []
    const inactive = new Set<string>()
    const seen = new Set<string>()
    const position = new Map<string, number>()
    ;(raw.get(spec.title) ?? []).forEach((row, i) => {
      if (isBlankRow(row) || (only && !only(row))) return
      const d = decode(row)
      if (d.errors.length > 0) issues.push({ sheet: spec.title, row: i + 2, messages: d.errors })
      if (!d.value) return
      if (seen.has(d.value.id)) {
        issues.push({ sheet: spec.title, row: i + 2, messages: [`ID duplicado: ${d.value.id} (linha copiada?)`] })
        return
      }
      seen.add(d.value.id)
      position.set(d.value.id, i)
      if (d.updatedAt) stamps.set(d.value.id, d.updatedAt)
      if (d.inactive) inactive.add(d.value.id)
      items.push(d.value)
    })
    return { items, inactive, position }
  }

  /** Junta as passadas (pai antes de filho, conta antes de débito) mas devolve na ORDEM DA PLANILHA — a que a pessoa vê. */
  const inSheetOrder = <T extends { id: string }>(...passes: { items: T[]; position: Map<string, number> }[]): T[] => {
    const pos = new Map(passes.flatMap((p) => [...p.position]))
    return passes.flatMap((p) => p.items).sort((a, b) => (pos.get(a.id) ?? 0) - (pos.get(b.id) ?? 0))
  }

  // Dependências de nome: categoria filha precisa da pai, débito precisa da conta.
  const parentOf = (row: RawRow) => !blank(row[columnIndex(CATEGORIES_SHEET, 'parent')])
  const linkOf = (row: RawRow) => !blank(row[columnIndex(ACCOUNTS_SHEET, 'linkedAccount')])

  const topCats = decodeSheet(CATEGORIES_SHEET, (r) => decodeCategory(r, []), (r) => !parentOf(r))
  const subCats = decodeSheet(CATEGORIES_SHEET, (r) => decodeCategory(r, topCats.items), parentOf)
  const plainAccounts = decodeSheet(ACCOUNTS_SHEET, (r) => decodeAccount(r, []), (r) => !linkOf(r))
  const linkedAccounts = decodeSheet(ACCOUNTS_SHEET, (r) => decodeAccount(r, plainAccounts.items), linkOf)

  const accounts = inSheetOrder(plainAccounts, linkedAccounts)
  const categories = inSheetOrder(topCats, subCats)
  const catalog = { accounts, categories }
  const recurrences = decodeSheet(RECURRENCES_SHEET, (r) => decodeRecurrence(r, catalog))

  return {
    accounts,
    categories,
    transactions: decodeSheet(TRANSACTIONS_SHEET, (r) => decodeTransaction(r, catalog)).items,
    recurrences: recurrences.items,
    archivedAccountIds: new Set([...plainAccounts.inactive, ...linkedAccounts.inactive]),
    archivedCategoryIds: new Set([...topCats.inactive, ...subCats.inactive]),
    inactiveRecurrenceIds: recurrences.inactive,
    stamps,
    issues,
  }
}

/** A grade não cresce sozinha: amplia antes de escrever além do fim. */
async function ensureRowCapacity(ctx: SheetsContext, title: string, neededRow: number): Promise<void> {
  const meta = await call(() =>
    ctx.api.spreadsheets.get({ spreadsheetId: ctx.spreadsheetId, fields: 'sheets(properties(sheetId,title,gridProperties(rowCount)))' }),
  )
  const sheet = meta.data.sheets?.find((s) => s.properties?.title === title)
  const rowCount = sheet?.properties?.gridProperties?.rowCount ?? 0
  if (neededRow <= rowCount) return
  const length = Math.ceil((neededRow - rowCount) / 500) * 500
  await call(() =>
    ctx.api.spreadsheets.batchUpdate({
      spreadsheetId: ctx.spreadsheetId,
      requestBody: { requests: [{ appendDimension: { sheetId: sheet?.properties?.sheetId, dimension: 'ROWS', length } }] },
    }),
  )
}

/**
 * Altera só algumas células de uma linha, achada pelo ID na hora (nunca por
 * número guardado). Usado para excluir sem reescrever a linha inteira. Devolve
 * `false` se o ID não existe.
 */
export async function patchRow(
  ctx: SheetsContext,
  spec: DataSheetSpec,
  id: string,
  values: Record<string, Cell>,
): Promise<boolean> {
  const idColumn = await readValues(ctx, ref(spec.title, 'A:A'))
  const index = idColumn.findIndex((r, i) => i > 0 && String(r[0] ?? '').trim() === id)
  if (index < 0) return false
  const row = index + 1
  const data = Object.entries(values).map(([key, value]) => ({
    range: ref(spec.title, `${columnLetter(columnIndex(spec, key))}${row}`),
    values: [[value]],
  }))
  await call(() =>
    ctx.api.spreadsheets.values.batchUpdate({
      spreadsheetId: ctx.spreadsheetId,
      requestBody: { valueInputOption: 'USER_ENTERED', data },
    }),
  )
  return true
}

export interface UpsertResult {
  updated: number
  appended: number
}

/**
 * Grava linhas por ID: atualiza no lugar a que já existe (a linha é achada pelo
 * ID na hora, nunca por número guardado — o usuário ordena e insere), acrescenta
 * o resto de uma vez no fim. Uma única chamada de escrita.
 *
 * `values.append` não serve: colunas derivadas se estendem até o fim da grade.
 */
export async function upsertRows(
  ctx: SheetsContext,
  spec: DataSheetSpec,
  rows: { id: string; cells: Cell[] }[],
): Promise<UpsertResult> {
  if (rows.length === 0) return { updated: 0, appended: 0 }
  const idColumn = await readValues(ctx, ref(spec.title, 'A:A'))
  const rowOf = new Map<string, number>()
  idColumn.forEach((r, i) => {
    const id = String(r[0] ?? '').trim()
    if (i > 0 && id && !rowOf.has(id)) rowOf.set(id, i + 1)
  })
  const last = columnLetter(spec.writableColumns - 1)
  const firstFree = Math.max(idColumn.length, 1) + 1

  const data: { range: string; values: Cell[][] }[] = []
  const fresh: Cell[][] = []
  let updated = 0
  for (const row of rows) {
    const at = rowOf.get(row.id)
    if (at) {
      data.push({ range: ref(spec.title, `A${at}:${last}${at}`), values: [row.cells] })
      updated++
    } else {
      fresh.push(row.cells)
    }
  }
  if (fresh.length > 0) {
    data.push({ range: ref(spec.title, `A${firstFree}:${last}${firstFree + fresh.length - 1}`), values: fresh })
    await ensureRowCapacity(ctx, spec.title, firstFree + fresh.length)
  }
  await call(() =>
    ctx.api.spreadsheets.values.batchUpdate({
      spreadsheetId: ctx.spreadsheetId,
      requestBody: { valueInputOption: 'USER_ENTERED', data },
    }),
  )
  return { updated, appended: fresh.length }
}
