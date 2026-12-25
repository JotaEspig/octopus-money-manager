import type { Account, Category } from '@/domain/types'
import {
  decodeAccount,
  decodeCategory,
  decodeRecurrence,
  decodeTransaction,
  encodeAccount,
  encodeCategory,
  encodeRecurrence,
  encodeTransaction,
  type Cell,
  type Decoded,
} from '@/sheets/codec'
import { normalizeLabel } from '@/sheets/schema'
import { exchangeSchema, type ExchangeDoc } from './format'

/**
 * Validação do JSON importado, em duas camadas:
 *
 * 1. FORMA (`exchangeSchema`, a mesma do JSON Schema publicado).
 * 2. COERÊNCIA — o que JSON Schema não expressa: IDs únicos, referências que
 *    existem (no arquivo ou na planilha), nomes únicos (a planilha referencia
 *    conta e categoria pelo NOME), regras por tipo de lançamento.
 *
 * Por último, cada item novo faz a volta pelo codec da planilha (grava e lê de
 * novo, em memória): o que passa aqui é garantidamente lido sem erro depois.
 *
 * Itens cujo ID já existe na planilha são ignorados pelo importador (só
 * acrescenta), então também não são validados contra ela.
 */

export class ExchangeValidationError extends Error {
  override name = 'ExchangeValidationError'
  constructor(readonly problems: string[]) {
    super(`O arquivo tem ${problems.length} problema(s): ${problems.slice(0, 3).join('; ')}${problems.length > 3 ? '…' : ''}`)
  }
}

const MAX_PROBLEMS = 50

export interface Existing {
  accounts: readonly Account[]
  categories: readonly Category[]
}

/** Lê e valida a FORMA. Lança `ExchangeValidationError` com o caminho de cada erro. */
export function parseExchange(json: unknown): ExchangeDoc {
  const r = exchangeSchema.safeParse(json)
  if (r.success) return r.data
  throw new ExchangeValidationError(
    r.error.issues.slice(0, MAX_PROBLEMS).map((i) => `${i.path.length > 0 ? i.path.map((p) => (typeof p === 'number' ? `[${p}]` : `.${String(p)}`)).join('').replace(/^\./, '') : '(raiz)'}: ${i.message}`),
  )
}

/** Como o Sheets guarda o que o codec grava: o apóstrofo de proteção some. */
function asStored(cells: Cell[]): unknown[] {
  return cells.map((c) => (typeof c === 'string' && c.startsWith("'") ? c.slice(1) : c))
}

function roundTrip<T>(decoded: Decoded<T>, label: string, problems: string[]): void {
  for (const m of decoded.errors) problems.push(`${label}: ${m}`)
}

export function validateExchange(doc: ExchangeDoc, existing: Existing): string[] {
  const problems: string[] = []
  const add = (m: string) => problems.length < MAX_PROBLEMS && problems.push(m)

  // --- IDs únicos dentro do arquivo -------------------------------------
  for (const [name, items] of [
    ['accounts', doc.accounts],
    ['categories', doc.categories],
    ['transactions', doc.transactions],
    ['recurrences', doc.recurrences],
  ] as const) {
    const seen = new Set<string>()
    items.forEach((it, i) => {
      if (seen.has(it.id)) add(`${name}[${i}]: ID "${it.id}" repetido no arquivo`)
      seen.add(it.id)
    })
  }

  // --- catálogo combinado: a planilha vence (o importador não sobrescreve) ---
  const haveAccount = new Set(existing.accounts.map((a) => a.id))
  const haveCategory = new Set(existing.categories.map((c) => c.id))
  const newAccounts = doc.accounts.filter((a) => !haveAccount.has(a.id))
  const newCategories = doc.categories.filter((c) => !haveCategory.has(c.id))
  const accounts: Account[] = [...existing.accounts, ...newAccounts.map(({ archived: _a, ...a }) => a)]
  const categories: Category[] = [...existing.categories, ...newCategories.map(({ archived: _a, ...c }) => c)]
  const accountById = new Map(accounts.map((a) => [a.id, a]))
  const categoryById = new Map(categories.map((c) => [c.id, c]))
  const catalog = { accounts, categories }
  const where = (name: string, i: number, id: string) => `${name}[${i}] (${id})`

  // --- contas ----------------------------------------------------------
  newAccounts.forEach((a) => {
    const i = doc.accounts.indexOf(a)
    const at = where('accounts', i, a.id)
    const clash = accounts.find((x) => x.id !== a.id && normalizeLabel(x.name) === normalizeLabel(a.name))
    if (clash) add(`${at}: já existe a conta "${clash.name}" (ID ${clash.id}); nomes de conta precisam ser únicos`)
    if (a.kind === 'credit_card' && (a.closingDay === null || a.dueDay === null)) add(`${at}: cartão de crédito precisa de closingDay e dueDay`)
    if (a.kind !== 'credit_card' && (a.closingDay !== null || a.dueDay !== null)) add(`${at}: closingDay/dueDay só valem para credit_card`)
    if (a.linkedAccountId !== null) {
      const linked = accountById.get(a.linkedAccountId)
      if (!linked) add(`${at}: linkedAccountId "${a.linkedAccountId}" não existe`)
      else if (linked.linkedAccountId !== null) add(`${at}: linkedAccountId precisa apontar para uma conta sem vínculo`)
      else if (linked.id === a.id) add(`${at}: a conta não pode ser vinculada a si mesma`)
    }
  })

  // --- categorias ------------------------------------------------------
  newCategories.forEach((c) => {
    const i = doc.categories.indexOf(c)
    const at = where('categories', i, c.id)
    if (c.parentId !== null) {
      const parent = categoryById.get(c.parentId)
      if (!parent) add(`${at}: parentId "${c.parentId}" não existe`)
      else if (parent.parentId !== null) add(`${at}: a categoria pai "${parent.name}" já é subcategoria (só há dois níveis)`)
      else if (parent.type !== c.type) add(`${at}: a categoria pai "${parent.name}" é de outro tipo`)
    }
    const clash = categories.find(
      (x) => x.id !== c.id && x.type === c.type && x.parentId === c.parentId && normalizeLabel(x.name) === normalizeLabel(c.name),
    )
    if (clash) add(`${at}: já existe a categoria irmã "${clash.name}" (ID ${clash.id}); nomes precisam ser únicos entre irmãs`)
  })

  // --- lançamentos e recorrências: referências e regras por tipo ---------
  const checkMovement = (
    at: string,
    m: { kind: string; accountId: string; toAccountId: string | null; categoryId: string | null; amountCents: number },
  ) => {
    if (!accountById.has(m.accountId)) add(`${at}: accountId "${m.accountId}" não existe`)
    if (m.kind === 'transfer') {
      if (m.toAccountId === null) add(`${at}: transfer precisa de toAccountId`)
      else if (!accountById.has(m.toAccountId)) add(`${at}: toAccountId "${m.toAccountId}" não existe`)
      else if (m.toAccountId === m.accountId) add(`${at}: origem e destino são a mesma conta`)
    } else if (m.toAccountId !== null) add(`${at}: toAccountId só vale para transfer`)
    if (m.categoryId !== null) {
      const cat = categoryById.get(m.categoryId)
      if (m.kind !== 'income' && m.kind !== 'expense') add(`${at}: categoryId só vale para income/expense`)
      else if (!cat) add(`${at}: categoryId "${m.categoryId}" não existe`)
      else if (cat.type !== m.kind) add(`${at}: a categoria "${cat.name}" é de ${cat.type}, não de ${m.kind}`)
    }
    if (m.amountCents === 0) add(`${at}: amountCents não pode ser zero`)
    else if (m.kind !== 'adjustment' && m.amountCents < 0) add(`${at}: amountCents deve ser positivo (o tipo define o sinal)`)
  }

  // `recurrenceId` não é conferido: a regra pode já ter sido apagada e a referência fica.
  doc.transactions.forEach((t, i) => {
    const at = where('transactions', i, t.id)
    checkMovement(at, t)
    if (t.installment && t.installment.number > t.installment.total) add(`${at}: parcela ${t.installment.number} de ${t.installment.total}`)
  })
  doc.recurrences.forEach((r, i) => {
    const at = where('recurrences', i, r.id)
    checkMovement(at, r)
    if (r.endDate !== null && r.endDate < r.nextDate) add(`${at}: endDate antes de nextDate`)
  })

  // --- rede de segurança: volta pelo codec da planilha --------------------
  if (problems.length === 0) {
    const tops = categories.filter((c) => c.parentId === null)
    const plain = accounts.filter((a) => a.linkedAccountId === null)
    for (const a of newAccounts) roundTrip(decodeAccount(asStored(encodeAccount(a, accounts)), plain), `accounts (${a.id})`, problems)
    for (const c of newCategories) roundTrip(decodeCategory(asStored(encodeCategory(c, categories)), tops), `categories (${c.id})`, problems)
    for (const t of doc.transactions) roundTrip(decodeTransaction(asStored(encodeTransaction(t, catalog, { updatedAt: '' })), catalog), `transactions (${t.id})`, problems)
    for (const r of doc.recurrences) roundTrip(decodeRecurrence(asStored(encodeRecurrence(r, catalog, { updatedAt: '' })), catalog), `recurrences (${r.id})`, problems)
  }

  return problems.slice(0, MAX_PROBLEMS)
}
