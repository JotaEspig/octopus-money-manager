import { formatDate, parseDate } from '@/lib/dates'
import { parseMoneyInput } from '@/lib/money'
import type { Account, Category, Recurrence, Transaction } from '@/domain/types'
import {
  ACCOUNTS_SHEET,
  ACCOUNT_KIND_LABEL,
  CATEGORIES_SHEET,
  FREQUENCY_LABEL,
  KIND_LABEL,
  RECURRENCES_SHEET,
  TRANSACTIONS_SHEET,
  columnIndex,
  labelLookup,
  normalizeLabel,
} from './schema'

/**
 * Codec linha ↔ domínio.
 *
 * Como a planilha é editada à mão, o decode NUNCA lança: linha malformada vira
 * `errors` que a interface mostra, e o resto da planilha continua legível. Nomes
 * (conta, categoria) são comparados sem diferenciar caixa nem acento.
 */

export type Cell = string | number | boolean
export type RawRow = readonly unknown[]

export interface Decoded<T> {
  value: T | null
  errors: string[]
  /** `Excluído` (lançamento) ou `Arquivada` (conta/categoria). */
  inactive: boolean
  /**
   * Carimbo `Atualizado em` (UTC ISO). Fica FORA do modelo do domínio — é
   * metadado da planilha — e serve à detecção de edição concorrente.
   */
  updatedAt?: string
}

export interface Catalog {
  accounts: readonly Account[]
  categories: readonly Category[]
}

// ---------------------------------------------------------------------------
// Células
// ---------------------------------------------------------------------------

/**
 * `USER_ENTERED` interpreta tudo: texto começando com `=`, `+`, `-` ou `@` viraria
 * fórmula. Todo TEXTO do usuário passa por aqui antes de ser escrito.
 */
export function escapeSheetsFormula(text: string): string {
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
}

/**
 * Linha vazia da grade. A validação de caixa de seleção preenche a coluna
 * inteira com FALSE, então `false` também conta como vazio — senão cada linha
 * sem uso pareceria um lançamento sem ID.
 */
export function isBlankRow(row: RawRow): boolean {
  return row.every((c) => c === undefined || c === null || c === false || String(c).trim() === '')
}

const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim())

function toBool(v: unknown): boolean {
  if (typeof v === 'boolean') return v
  return ['true', 'verdadeiro', 'sim', '1'].includes(text(v).toLowerCase())
}

function toInt(v: unknown): number | null {
  if (text(v) === '') return null
  const n = Number(v)
  return Number.isInteger(n) ? n : null
}

/** Serial do Sheets (dias desde 30/12/1899), ISO ou `dd/mm/aaaa` → `YYYY-MM-DD`. */
export function parseSheetDate(v: unknown): string | null {
  if (typeof v === 'number' && Number.isFinite(v)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86_400_000)
    return formatDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
  }
  const s = text(v)
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s)
  const iso = br ? formatDate(Number(br[3]), Number(br[2]), Number(br[1])) : s
  try {
    const { year, month, day } = parseDate(iso)
    // Rejeita 31/02: a data precisa sobreviver ao ida-e-volta.
    const d = new Date(Date.UTC(year, month - 1, day))
    return d.getUTCMonth() === month - 1 && d.getUTCDate() === day ? iso : null
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// Resolução de nomes
// ---------------------------------------------------------------------------

function findAccount(accounts: readonly Account[], name: string, errors: string[], label: string): Account | null {
  const key = normalizeLabel(name)
  const hits = accounts.filter((a) => normalizeLabel(a.name) === key)
  if (hits.length === 1) return hits[0] ?? null
  errors.push(hits.length === 0 ? `${label} "${name}" não existe` : `${label} "${name}" está duplicada`)
  return null
}

function findCategory(
  categories: readonly Category[],
  type: Category['type'],
  top: string,
  sub: string,
  errors: string[],
): Category | null {
  const same = (a: string, b: string) => normalizeLabel(a) === normalizeLabel(b)
  const parent = categories.find((c) => c.type === type && c.parentId === null && same(c.name, top))
  if (!parent) {
    errors.push(`Categoria "${top}" não existe como categoria de ${type === 'income' ? 'receita' : 'despesa'}`)
    return null
  }
  if (!sub) return parent
  const child = categories.find((c) => c.parentId === parent.id && same(c.name, sub))
  if (!child) errors.push(`Subcategoria "${sub}" não existe em "${parent.name}"`)
  return child ?? null
}

// ---------------------------------------------------------------------------
// Lançamentos
// ---------------------------------------------------------------------------

const TX = TRANSACTIONS_SHEET
const col = (key: string) => columnIndex(TX, key)
const KIND_BY_LABEL = labelLookup(KIND_LABEL)

export interface EncodeOptions {
  /** Carimbo UTC ISO 8601 da gravação. */
  updatedAt: string
  deleted?: boolean
}

export function encodeTransaction(t: Transaction, catalog: Catalog, opts: EncodeOptions): Cell[] {
  const accountName = (id: string | null) => catalog.accounts.find((a) => a.id === id)?.name ?? ''
  const category = catalog.categories.find((c) => c.id === t.categoryId)
  const parent = category?.parentId ? catalog.categories.find((c) => c.id === category.parentId) : undefined

  const cells: Record<string, Cell> = {
    id: t.id,
    date: t.date,
    kind: KIND_LABEL[t.kind],
    account: escapeSheetsFormula(accountName(t.accountId)),
    toAccount: escapeSheetsFormula(accountName(t.toAccountId)),
    category: escapeSheetsFormula(parent?.name ?? category?.name ?? ''),
    subcategory: escapeSheetsFormula(parent ? (category?.name ?? '') : ''),
    amount: t.amountCents / 100,
    description: escapeSheetsFormula(t.description),
    tags: escapeSheetsFormula(t.tags.join(', ')),
    installmentNumber: t.installment?.number ?? '',
    installmentTotal: t.installment?.total ?? '',
    installmentGroup: t.installment?.groupId ?? '',
    recurrenceId: t.recurrenceId ?? '',
    excludeFromReports: t.excludeFromReports,
    sourceUids: t.sourceUids.join(' | '),
    updatedAt: opts.updatedAt,
    deleted: opts.deleted ?? false,
  }
  return TX.columns.slice(0, TX.writableColumns).map((c) => cells[c.key] ?? '')
}

export function decodeTransaction(row: RawRow, catalog: Catalog): Decoded<Transaction> {
  const get = (key: string) => row[col(key)]
  if (toBool(get('deleted'))) return { value: null, errors: [], inactive: true }

  const errors: string[] = []
  const id = text(get('id'))
  if (!id) errors.push('Linha sem ID (o Apps Script preenche ao editar a planilha)')

  const date = parseSheetDate(get('date'))
  if (!date) errors.push(`Data inválida: "${text(get('date'))}"`)

  const kind = KIND_BY_LABEL.get(normalizeLabel(text(get('kind'))))
  if (!kind) errors.push(`Tipo inválido: "${text(get('kind'))}" (use ${Object.values(KIND_LABEL).join(', ')})`)

  const accountName = text(get('account'))
  const account = accountName
    ? findAccount(catalog.accounts, accountName, errors, 'Conta')
    : (errors.push('Conta obrigatória'), null)

  let toAccount: Account | null = null
  if (kind === 'transfer') {
    const toName = text(get('toAccount'))
    toAccount = toName ? findAccount(catalog.accounts, toName, errors, 'Conta destino') : (errors.push('Transferência precisa de conta destino'), null)
    if (account && toAccount && account.id === toAccount.id) errors.push('Origem e destino da transferência são a mesma conta')
  }

  const amountCents = parseMoneyInput(get('amount'))
  if (amountCents === null || amountCents === 0) errors.push(`Valor inválido: "${text(get('amount'))}"`)
  else if (kind && kind !== 'adjustment' && amountCents < 0) errors.push('Valor deve ser positivo (o tipo define o sinal)')

  let categoryId: string | null = null
  const catName = text(get('category'))
  if (catName && (kind === 'income' || kind === 'expense')) {
    categoryId = findCategory(catalog.categories, kind, catName, text(get('subcategory')), errors)?.id ?? null
  }

  const number = toInt(get('installmentNumber'))
  const total = toInt(get('installmentTotal'))
  let installment: Transaction['installment'] = null
  if (number !== null || total !== null) {
    if (number === null || total === null || number < 1 || number > total) {
      errors.push(`Parcela inválida: ${text(get('installmentNumber'))} de ${text(get('installmentTotal'))}`)
    } else {
      installment = { groupId: text(get('installmentGroup')) || id, number, total }
    }
  }

  if (errors.length > 0 || !date || !kind || !account || amountCents === null) {
    return { value: null, errors, inactive: false }
  }

  return {
    inactive: false,
    errors: [],
    updatedAt: text(get('updatedAt')),
    value: {
      id,
      kind,
      date,
      accountId: account.id,
      toAccountId: toAccount?.id ?? null,
      categoryId,
      amountCents,
      description: text(get('description')),
      tags: [...new Set(text(get('tags')).split(/[,;]/).map((t) => t.trim()).filter(Boolean))],
      installment,
      recurrenceId: text(get('recurrenceId')) || null,
      excludeFromReports: toBool(get('excludeFromReports')),
      sourceUids: text(get('sourceUids')).split('|').map((s) => s.trim()).filter(Boolean),
    },
  }
}

// ---------------------------------------------------------------------------
// Contas
// ---------------------------------------------------------------------------

const AC = ACCOUNTS_SHEET
const ACCOUNT_KIND_BY_LABEL = labelLookup(ACCOUNT_KIND_LABEL)

export function encodeAccount(a: Account, all: readonly Account[], archived = false): Cell[] {
  const cells: Record<string, Cell> = {
    id: a.id,
    name: escapeSheetsFormula(a.name),
    group: escapeSheetsFormula(a.groupName),
    kind: ACCOUNT_KIND_LABEL[a.kind],
    closingDay: a.closingDay ?? '',
    dueDay: a.dueDay ?? '',
    linkedAccount: escapeSheetsFormula(all.find((x) => x.id === a.linkedAccountId)?.name ?? ''),
    currency: a.currency,
    order: a.order,
    archived,
  }
  return AC.columns.slice(0, AC.writableColumns).map((c) => cells[c.key] ?? '')
}

export function decodeAccount(row: RawRow, all: readonly Account[]): Decoded<Account> {
  const get = (key: string) => row[columnIndex(AC, key)]
  const errors: string[] = []
  const id = text(get('id'))
  if (!id) errors.push('Linha sem ID')
  const name = text(get('name'))
  if (!name) errors.push('Nome obrigatório')
  const kind = ACCOUNT_KIND_BY_LABEL.get(normalizeLabel(text(get('kind'))))
  if (!kind) errors.push(`Tipo inválido: "${text(get('kind'))}"`)

  const closingDay = toInt(get('closingDay'))
  const dueDay = toInt(get('dueDay'))
  if (kind === 'credit_card') {
    for (const [label, day] of [['Fecha dia', closingDay], ['Vence dia', dueDay]] as const) {
      if (day === null || day < 1 || day > 31) errors.push(`${label} deve ficar entre 1 e 31 em cartão de crédito`)
    }
  }

  const linkedName = text(get('linkedAccount'))
  const linked = linkedName ? findAccount(all, linkedName, errors, 'Conta de débito') : null

  if (errors.length > 0 || !kind) return { value: null, errors, inactive: toBool(get('archived')) }
  return {
    errors: [],
    inactive: toBool(get('archived')),
    value: {
      id,
      name,
      kind,
      groupName: text(get('group')),
      closingDay: kind === 'credit_card' ? closingDay : null,
      dueDay: kind === 'credit_card' ? dueDay : null,
      linkedAccountId: linked?.id ?? null,
      order: toInt(get('order')) ?? 0,
      currency: text(get('currency')) || 'BRL',
    },
  }
}

// ---------------------------------------------------------------------------
// Categorias
// ---------------------------------------------------------------------------

const CA = CATEGORIES_SHEET
const CATEGORY_TYPE_LABEL = { income: 'Receita', expense: 'Despesa' } as const
const CATEGORY_TYPE_BY_LABEL = labelLookup(CATEGORY_TYPE_LABEL)

export function encodeCategory(c: Category, all: readonly Category[], archived = false): Cell[] {
  const cells: Record<string, Cell> = {
    id: c.id,
    name: escapeSheetsFormula(c.name),
    type: CATEGORY_TYPE_LABEL[c.type],
    parent: escapeSheetsFormula(all.find((x) => x.id === c.parentId)?.name ?? ''),
    order: c.order,
    archived,
  }
  return CA.columns.slice(0, CA.writableColumns).map((col) => cells[col.key] ?? '')
}

export function decodeCategory(row: RawRow, all: readonly Category[]): Decoded<Category> {
  const get = (key: string) => row[columnIndex(CA, key)]
  const errors: string[] = []
  const id = text(get('id'))
  if (!id) errors.push('Linha sem ID')
  const name = text(get('name'))
  if (!name) errors.push('Nome obrigatório')
  const type = CATEGORY_TYPE_BY_LABEL.get(normalizeLabel(text(get('type'))))
  if (!type) errors.push(`Tipo inválido: "${text(get('type'))}" (use Receita ou Despesa)`)

  let parentId: string | null = null
  const parentName = text(get('parent'))
  if (parentName && type) {
    const parent = all.find((c) => c.type === type && c.parentId === null && normalizeLabel(c.name) === normalizeLabel(parentName))
    if (parent) parentId = parent.id
    else errors.push(`Categoria pai "${parentName}" não existe como categoria de ${type === 'income' ? 'receita' : 'despesa'}`)
  }

  const inactive = toBool(get('archived'))
  if (errors.length > 0 || !type) return { value: null, errors, inactive }
  return { errors: [], inactive, value: { id, name, type, parentId, order: toInt(get('order')) ?? 0 } }
}

// ---------------------------------------------------------------------------
// Recorrências
// ---------------------------------------------------------------------------

const RE = RECURRENCES_SHEET
const FREQUENCY_BY_LABEL = labelLookup(FREQUENCY_LABEL)

export function encodeRecurrence(r: Recurrence, catalog: Catalog, opts: { updatedAt: string; inactive?: boolean }): Cell[] {
  const accountName = (id: string | null) => catalog.accounts.find((a) => a.id === id)?.name ?? ''
  const category = catalog.categories.find((c) => c.id === r.categoryId)
  const parent = category?.parentId ? catalog.categories.find((c) => c.id === category.parentId) : undefined
  const cells: Record<string, Cell> = {
    id: r.id,
    kind: KIND_LABEL[r.kind],
    frequency: FREQUENCY_LABEL[r.frequency],
    account: escapeSheetsFormula(accountName(r.accountId)),
    toAccount: escapeSheetsFormula(accountName(r.toAccountId)),
    category: escapeSheetsFormula(parent?.name ?? category?.name ?? ''),
    subcategory: escapeSheetsFormula(parent ? (category?.name ?? '') : ''),
    amount: r.amountCents / 100,
    description: escapeSheetsFormula(r.description),
    nextDate: r.nextDate,
    endDate: r.endDate ?? '',
    active: !opts.inactive,
    updatedAt: opts.updatedAt,
  }
  return RE.columns.slice(0, RE.writableColumns).map((c) => cells[c.key] ?? '')
}

export function decodeRecurrence(row: RawRow, catalog: Catalog): Decoded<Recurrence> {
  const get = (key: string) => row[columnIndex(RE, key)]
  const inactive = text(get('active')) !== '' && !toBool(get('active'))
  const errors: string[] = []
  const id = text(get('id'))
  if (!id) errors.push('Linha sem ID')
  const kind = KIND_BY_LABEL.get(normalizeLabel(text(get('kind'))))
  if (!kind || kind === 'adjustment') errors.push(`Tipo inválido: "${text(get('kind'))}"`)
  const frequency = FREQUENCY_BY_LABEL.get(normalizeLabel(text(get('frequency'))))
  if (!frequency) errors.push(`Frequência inválida: "${text(get('frequency'))}"`)

  const account = text(get('account')) ? findAccount(catalog.accounts, text(get('account')), errors, 'Conta') : (errors.push('Conta obrigatória'), null)
  let toAccount: Account | null = null
  if (kind === 'transfer') {
    toAccount = text(get('toAccount')) ? findAccount(catalog.accounts, text(get('toAccount')), errors, 'Conta destino') : (errors.push('Transferência precisa de conta destino'), null)
  }
  const amountCents = parseMoneyInput(get('amount'))
  if (amountCents === null || amountCents <= 0) errors.push(`Valor inválido: "${text(get('amount'))}"`)
  const nextDate = parseSheetDate(get('nextDate'))
  if (!nextDate) errors.push(`Próxima data inválida: "${text(get('nextDate'))}"`)
  const endDate = text(get('endDate')) ? parseSheetDate(get('endDate')) : null
  if (text(get('endDate')) && !endDate) errors.push(`Data de término inválida: "${text(get('endDate'))}"`)

  let categoryId: string | null = null
  if (text(get('category')) && (kind === 'income' || kind === 'expense')) {
    categoryId = findCategory(catalog.categories, kind, text(get('category')), text(get('subcategory')), errors)?.id ?? null
  }

  if (errors.length > 0 || !kind || kind === 'adjustment' || !frequency || !account || amountCents === null || !nextDate) {
    return { value: null, errors, inactive }
  }
  return {
    errors: [],
    inactive,
    updatedAt: text(get('updatedAt')),
    value: {
      id,
      kind,
      frequency,
      accountId: account.id,
      toAccountId: toAccount?.id ?? null,
      categoryId,
      amountCents,
      description: text(get('description')),
      nextDate,
      endDate,
    },
  }
}
