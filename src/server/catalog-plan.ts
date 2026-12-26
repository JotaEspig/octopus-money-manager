import type { Account, Category, Recurrence, Transaction } from '@/domain/types'
import { InputError, NotFoundError } from '@/lib/errors'
import { toCents } from '@/lib/money'
import type { AccountInput, CategoryInput } from '@/lib/schemas'
import { ACCOUNT_KIND_LABEL, normalizeLabel } from '@/domain/labels'

/**
 * Cadastro de contas e categorias — regras PURAS.
 *
 * A planilha guarda NOMES (não ids) nas colunas de conta e categoria dos
 * lançamentos. Logo, RENOMEAR (ou mover de categoria-mãe) exige reescrever todos
 * os lançamentos e recorrências que a usam; senão eles viram linhas "com
 * problema". Estas funções devolvem exatamente o que reescrever.
 */

export interface CatalogState {
  accounts: readonly Account[]
  categories: readonly Category[]
  transactions: readonly Transaction[]
  recurrences: readonly Recurrence[]
  archivedAccountIds: ReadonlySet<string>
  archivedCategoryIds: ReadonlySet<string>
}

export interface CatalogChange {
  /** Contas a (re)gravar: a editada e as que apontam para ela como "Débito em". */
  accounts: Account[]
  categories: Category[]
  /** Reescritos por causa de um renome (só o texto do nome muda). */
  transactions: Transaction[]
  recurrences: Recurrence[]
  /** Lançamentos criados junto (saldo inicial). */
  newTransactions: Transaction[]
  /** Estado FINAL dos arquivados — vale para quem está sendo regravado. */
  archivedAccountIds: Set<string>
  archivedCategoryIds: Set<string>
}

const empty = (state: CatalogState): CatalogChange => ({
  accounts: [],
  categories: [],
  transactions: [],
  recurrences: [],
  newTransactions: [],
  archivedAccountIds: new Set(state.archivedAccountIds),
  archivedCategoryIds: new Set(state.archivedCategoryIds),
})

const sameName = (a: string, b: string) => normalizeLabel(a) === normalizeLabel(b)

// ---------------------------------------------------------------------------
// Contas
// ---------------------------------------------------------------------------

export function planAccount(
  input: AccountInput,
  id: string | null,
  state: CatalogState,
  deps: { newId: () => string; today: string },
): CatalogChange {
  const existing = id ? state.accounts.find((a) => a.id === id) : undefined
  if (id && !existing) throw new NotFoundError('Esta conta não existe mais. Recarregue o app.')

  // Nome é a chave de quem edita a planilha à mão: duplicado vira ambiguidade.
  const clash = state.accounts.find((a) => a.id !== id && sameName(a.name, input.name))
  if (clash) throw new InputError(`Já existe uma conta chamada "${clash.name.trim()}". Escolha outro nome.`)

  if (input.linkedAccountId) {
    if (input.linkedAccountId === id) throw new InputError('Uma conta não pode ser vinculada a ela mesma.')
    const linked = state.accounts.find((a) => a.id === input.linkedAccountId)
    if (!linked) throw new InputError('A conta de débito escolhida não existe mais. Recarregue o app.')
    if (linked.kind === 'credit_card' || linked.kind === 'debit_card') throw new InputError('O cartão de débito deve ser vinculado a uma conta, não a outro cartão.')
  }

  const isCredit = input.kind === 'credit_card'
  const account: Account = {
    id: existing?.id ?? deps.newId(),
    name: input.name.trim(),
    kind: input.kind,
    groupName: existing?.groupName ?? ACCOUNT_KIND_LABEL[input.kind],
    closingDay: isCredit ? (input.closingDay ?? null) : null,
    dueDay: isCredit ? (input.dueDay ?? null) : null,
    linkedAccountId: input.kind === 'debit_card' ? (input.linkedAccountId ?? null) : null,
    order: existing?.order ?? Math.max(0, ...state.accounts.map((a) => a.order)) + 1,
    currency: existing?.currency ?? 'BRL',
  }

  const change = empty(state)
  change.accounts.push(account)
  if (input.archived) change.archivedAccountIds.add(account.id)
  else change.archivedAccountIds.delete(account.id)

  if (!existing) {
    // Saldo inicial = ajuste de saldo (não é receita nem despesa).
    const initial = input.initialBalance ? toCents(input.initialBalance) : 0
    if (initial !== 0) {
      change.newTransactions.push({
        id: deps.newId(),
        kind: 'adjustment',
        date: deps.today,
        accountId: account.id,
        toAccountId: null,
        categoryId: null,
        amountCents: initial,
        description: 'Saldo inicial',
        tags: [],
        installment: null,
        recurrenceId: null,
        excludeFromReports: false,
        sourceUids: [],
      })
    }
    return change
  }

  if (existing.name !== account.name) {
    // Renomeou: tudo que guarda o NOME dela precisa ser reescrito.
    change.transactions = state.transactions.filter((t) => t.accountId === id || t.toAccountId === id).map((t) => ({ ...t }))
    change.recurrences = state.recurrences.filter((r) => r.accountId === id || r.toAccountId === id).map((r) => ({ ...r }))
    // Cartões de débito vinculados a ela guardam o nome na coluna "Débito em".
    for (const a of state.accounts) if (a.linkedAccountId === id) change.accounts.push({ ...a })
  }
  return change
}

// ---------------------------------------------------------------------------
// Categorias
// ---------------------------------------------------------------------------

export function planCategory(
  input: CategoryInput,
  id: string | null,
  state: CatalogState,
  deps: { newId: () => string },
): CatalogChange {
  const existing = id ? state.categories.find((c) => c.id === id) : undefined
  if (id && !existing) throw new NotFoundError('Esta categoria não existe mais. Recarregue o app.')
  // O tipo não muda depois de criada: os lançamentos dela seriam de outro tipo e a planilha os rejeitaria.
  if (existing && existing.type !== input.type) throw new InputError('Não é possível mudar o tipo (receita/despesa) de uma categoria existente. Crie outra.')

  const parentId = input.parentId ?? null
  if (parentId) {
    const parent = state.categories.find((c) => c.id === parentId)
    if (!parent) throw new InputError('A categoria principal escolhida não existe mais. Recarregue o app.')
    if (parent.type !== input.type) throw new InputError('A categoria principal precisa ser do mesmo tipo.')
    if (parent.parentId !== null) throw new InputError('Só há dois níveis: uma subcategoria não pode ter subcategorias.')
    if (parentId === id) throw new InputError('Uma categoria não pode ser subcategoria dela mesma.')
  }
  const children = id ? state.categories.filter((c) => c.parentId === id) : []
  if (parentId && children.length > 0) throw new InputError('Esta categoria tem subcategorias; mova-as antes de torná-la uma subcategoria.')

  // Nome único entre irmãs do mesmo tipo (a planilha acha a categoria por nome + tipo + mãe).
  const clash = state.categories.find((c) => c.id !== id && c.type === input.type && c.parentId === parentId && sameName(c.name, input.name))
  if (clash) throw new InputError(`Já existe "${clash.name}" ${parentId ? 'nesta categoria' : 'entre as categorias principais'}.`)

  const category: Category = {
    id: existing?.id ?? deps.newId(),
    name: input.name.trim(),
    type: input.type,
    parentId,
    order: existing?.order ?? Math.max(0, ...state.categories.map((c) => c.order)) + 1,
  }

  const change = empty(state)
  change.categories.push(category)
  if (input.archived) change.archivedCategoryIds.add(category.id)
  else change.archivedCategoryIds.delete(category.id)

  if (existing && (existing.name !== category.name || existing.parentId !== category.parentId)) {
    // A coluna Categoria dos lançamentos guarda o nome da MÃE; renomear a mãe afeta também as filhas.
    const affected = new Set([category.id, ...(existing.parentId === null ? children.map((c) => c.id) : [])])
    change.transactions = state.transactions.filter((t) => t.categoryId && affected.has(t.categoryId)).map((t) => ({ ...t }))
    change.recurrences = state.recurrences.filter((r) => r.categoryId && affected.has(r.categoryId)).map((r) => ({ ...r }))
    // As subcategorias guardam o nome da mãe na coluna "Categoria pai".
    if (existing.parentId === null && existing.name !== category.name) for (const c of children) change.categories.push({ ...c })
  }
  return change
}

/** O estado do catálogo depois da mudança — o que o `encode*` deve usar para escrever nomes. */
export function applyToCatalog<T extends { id: string }>(list: readonly T[], changed: readonly T[]): T[] {
  const byId = new Map(changed.map((x) => [x.id, x]))
  const merged = list.map((x) => byId.get(x.id) ?? x)
  return [...merged, ...changed.filter((x) => !list.some((y) => y.id === x.id))]
}
