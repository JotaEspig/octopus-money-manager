import type { Account, Category, Recurrence, Transaction } from '@/domain/types'
import { InputError, NotFoundError } from '@/lib/errors'
import { toCents } from '@/lib/money'
import type { AccountInput, CategoryInput } from '@/lib/schemas'
import { ACCOUNT_KIND_LABEL, normalizeLabel } from '@/domain/labels'

/**
 * Cadastro de contas e categorias — regras PURAS.
 *
 * Lançamentos citam conta e categoria por ID: renomear ou mover não reescreve
 * nada além da própria conta/categoria. Nomes continuam únicos porque é por
 * eles que a pessoa escolhe nas listas.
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
  /** Conta a gravar (a criada ou editada). */
  accounts: Account[]
  categories: Category[]
  /** Lançamentos criados junto (saldo inicial). */
  newTransactions: Transaction[]
  /** Estado FINAL dos arquivados — vale para quem está sendo regravado. */
  archivedAccountIds: Set<string>
  archivedCategoryIds: Set<string>
}

const empty = (state: CatalogState): CatalogChange => ({
  accounts: [],
  categories: [],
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

  // Nome duplicado: a pessoa não distingue as duas nas listas.
  const clash = state.accounts.find((a) => a.id !== id && sameName(a.name, input.name))
  if (clash) throw new InputError(`Já existe uma conta chamada "${clash.name.trim()}". Escolha outro nome.`)

  if (input.linkedAccountId) {
    if (input.linkedAccountId === id) throw new InputError('Uma conta não pode ser vinculada a ela mesma.')
    const linked = state.accounts.find((a) => a.id === input.linkedAccountId)
    if (!linked) throw new InputError('A conta de débito escolhida não existe mais. Recarregue o app.')
    if (linked.kind === 'credit_card' || linked.kind === 'debit_card') throw new InputError('O cartão de débito deve ser vinculado a uma conta, não a outro cartão.')
  }

  // Conta que é caixa de corretora (operações do Investimentos apontam para ela)
  // continua sendo de investimento: senão a operação sai do caixa de um banco.
  if (existing?.kind === 'investment' && input.kind !== 'investment' && state.transactions.some((t) => t.tradeId && t.accountId === existing.id)) {
    throw new InputError(`"${existing.name.trim()}" tem operações do Investimentos ligadas a ela e precisa continuar do tipo Investimento.`)
  }

  // Moeda: os valores gravados são na moeda da conta, então trocá-la com
  // lançamento próprio reescreveria o sentido deles. As operações da carteira
  // são recalculadas e não contam.
  const currency = input.currency ?? existing?.currency ?? 'BRL'
  if (existing && currency !== (existing.currency || 'BRL')) {
    const own = state.transactions.some((t) => !t.tradeId && (t.accountId === existing.id || t.toAccountId === existing.id))
    if (own) throw new InputError(`"${existing.name.trim()}" já tem lançamentos em ${existing.currency}; a moeda não muda mais. Crie outra conta.`)
  }
  if (currency !== 'BRL' && (input.kind === 'credit_card' || input.kind === 'debit_card')) throw new InputError('Cartão só em reais.')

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
    currency,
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

  // Renomear não reescreve nada: lançamentos citam a conta por ID.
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
  // O tipo não muda depois de criada: os lançamentos dela ficariam com categoria do tipo errado.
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

  // Nome único entre irmãs do mesmo tipo (senão não se distinguem na lista).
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

  // Renomear ou mover não reescreve lançamentos: eles citam a categoria por ID.
  return change
}

/** O estado do catálogo depois da mudança — o que o `encode*` deve usar para escrever nomes. */
export function applyToCatalog<T extends { id: string }>(list: readonly T[], changed: readonly T[]): T[] {
  const byId = new Map(changed.map((x) => [x.id, x]))
  const merged = list.map((x) => byId.get(x.id) ?? x)
  return [...merged, ...changed.filter((x) => !list.some((y) => y.id === x.id))]
}
