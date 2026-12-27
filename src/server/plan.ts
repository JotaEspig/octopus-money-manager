import { buildInstallments } from '@/domain/installments'
import type { Account, Category, Recurrence, Transaction } from '@/domain/types'
import { addMonths } from '@/lib/dates'
import { ConflictError, InputError, NotFoundError } from '@/lib/errors'
import { toCents } from '@/lib/money'
import type { CreateTransactionInput, PayCardInput, UpdateRecurrenceInput, UpdateTransactionInput } from '@/lib/schemas'

/**
 * Regras de escrita — PURAS. Recebem o que existe e o que foi pedido e devolvem
 * o que deve ser gravado (ou lançam um erro de negócio). Nada aqui fala com o
 * Sheets: `commands.ts` só executa o plano. É o que se testa sem rede.
 */

export interface Catalog {
  accounts: readonly Account[]
  categories: readonly Category[]
  archivedAccountIds: ReadonlySet<string>
}

export interface Deps {
  newId: () => string
}

export interface CreatePlan {
  transactions: Transaction[]
  recurrence: Recurrence | null
}

function requireAccount(catalog: Catalog, id: string, label: string, allowArchived = false): Account {
  const account = catalog.accounts.find((a) => a.id === id)
  if (!account) throw new InputError(`${label} não existe mais. Recarregue o app.`)
  if (!allowArchived && catalog.archivedAccountIds.has(id)) throw new InputError(`${label} "${account.name}" está arquivada.`)
  return account
}

/** Categoria só vale em receita/despesa, e do mesmo tipo do lançamento. */
function requireCategory(catalog: Catalog, kind: Transaction['kind'], categoryId: string | null | undefined): string | null {
  if (kind === 'transfer' || kind === 'adjustment') return null // transferência e ajuste não têm categoria
  if (!categoryId) return null
  const category = catalog.categories.find((c) => c.id === categoryId)
  if (!category) throw new InputError('A categoria escolhida não existe mais. Recarregue o app.')
  if (category.type !== kind) {
    throw new InputError(`A categoria "${category.name}" é de ${category.type === 'income' ? 'receita' : 'despesa'}, não combina com este lançamento.`)
  }
  return category.id
}

/**
 * Câmbio: transferência entre contas de moedas diferentes guarda o valor que
 * ENTRA, na moeda do destino (obrigatório). Na mesma moeda o valor recebido não
 * se aplica e é descartado (uma edição que juntou as moedas não deixa resto).
 */
function exchangeTarget(
  input: { kind: Transaction['kind']; toAmount?: number | null | undefined },
  from: Account,
  to: Account | null,
): { toAmountCents?: number } {
  if (input.kind !== 'transfer' || !to || (from.currency || 'BRL') === (to.currency || 'BRL')) return {}
  if (input.toAmount == null) {
    throw new InputError(`"${from.name.trim()}" é em ${from.currency} e "${to.name.trim()}" em ${to.currency}: informe quanto entrou em ${to.currency}.`)
  }
  return { toAmountCents: toCents(input.toAmount) }
}

export function planCreate(input: CreateTransactionInput, catalog: Catalog, deps: Deps): CreatePlan {
  const from = requireAccount(catalog, input.accountId, 'A conta')
  const to = input.kind === 'transfer' && input.toAccountId ? requireAccount(catalog, input.toAccountId, 'A conta de destino') : null
  const categoryId = requireCategory(catalog, input.kind, input.categoryId)
  const cents = toCents(input.amount)
  const exchange = exchangeTarget(input, from, to)
  if (exchange.toAmountCents !== undefined && input.repeatMonthly) {
    throw new InputError('Câmbio não se repete: a cotação muda todo mês. Lance cada um.')
  }

  const common = {
    kind: input.kind,
    accountId: input.accountId,
    toAccountId: input.kind === 'transfer' ? (input.toAccountId ?? null) : null,
    categoryId,
    description: input.description.trim(),
    tags: input.tags,
    excludeFromReports: input.excludeFromReports,
  } as const

  // Compra parcelada: N despesas mensais que somam o total.
  if (input.installments > 1) {
    const transactions = buildInstallments({
      groupId: deps.newId(),
      firstDate: input.date,
      totalCents: cents,
      installments: input.installments,
      accountId: input.accountId,
      categoryId,
      description: common.description,
      tags: input.tags,
    }).map((t) => ({ ...t, id: deps.newId(), excludeFromReports: input.excludeFromReports }))
    return { transactions, recurrence: null }
  }

  // Recorrência mensal: regra + a primeira ocorrência, no mesmo padrão de ID de `src/domain/recurrences.ts`.
  if (input.repeatMonthly && (input.kind === 'income' || input.kind === 'expense' || input.kind === 'transfer')) {
    const ruleId = deps.newId()
    const first: Transaction = {
      ...common,
      id: `${ruleId}_${input.date}_1`,
      date: input.date,
      amountCents: cents,
      installment: null,
      recurrenceId: ruleId,
      sourceUids: [],
    }
    const recurrence: Recurrence = {
      id: ruleId,
      kind: input.kind,
      frequency: 'monthly',
      accountId: input.accountId,
      toAccountId: common.toAccountId,
      categoryId,
      amountCents: cents,
      description: common.description,
      nextDate: addMonths(input.date, 1),
      endDate: null,
    }
    return { transactions: [first], recurrence }
  }

  const single: Transaction = {
    ...common,
    id: deps.newId(),
    date: input.date,
    amountCents: cents,
    ...exchange,
    installment: null,
    recurrenceId: null,
    sourceUids: [],
  }
  return { transactions: [single], recurrence: null }
}

/**
 * Concorrência otimista: o app leva de volta o carimbo que leu. Se o registro
 * foi alterado desde então (outra aba, o agente), recusa em vez de sobrescrever. Carimbo
 * vazio (chamada sem app) não checa.
 */
export function assertUnchanged(expected: string, current: string | undefined): void {
  if (expected && current && current !== expected) {
    throw new ConflictError('Este lançamento foi alterado (em outra aba ou pelo agente) depois que você o abriu. Recarregue e tente de novo.')
  }
}

/** Lançamento calculado de uma operação: muda-se a operação, no Investimentos. */
export function assertNotFromTrade(t: Transaction): void {
  if (t.tradeId) throw new InputError('Este lançamento vem de uma operação do Investimentos. Para mudá-lo, desfaça a operação lá e registre de novo.')
}

/**
 * Edição de UM lançamento (numa compra parcelada, só aquela parcela). Mantém
 * parcela, recorrência e origem. Lança `ConflictError` se o registro mudou
 * depois que o app o leu.
 */
export function planUpdate(
  id: string,
  input: UpdateTransactionInput,
  existing: Transaction | undefined,
  currentStamp: string | undefined,
  catalog: Catalog,
): Transaction {
  if (!existing) throw new NotFoundError('Este lançamento não existe mais (foi excluído?). Recarregue o app.')
  assertNotFromTrade(existing)
  assertUnchanged(input.expectedUpdatedAt, currentStamp)
  const from = requireAccount(catalog, input.accountId, 'A conta', true)
  const to = input.kind === 'transfer' && input.toAccountId ? requireAccount(catalog, input.toAccountId, 'A conta de destino', true) : null
  const categoryId = requireCategory(catalog, input.kind, input.categoryId)
  const { toAmountCents: _old, ...rest } = existing

  return {
    ...rest,
    ...exchangeTarget(input, from, to),
    kind: input.kind,
    date: input.date,
    accountId: input.accountId,
    toAccountId: input.kind === 'transfer' ? (input.toAccountId ?? null) : null,
    categoryId,
    amountCents: toCents(input.amount),
    description: input.description.trim(),
    tags: input.tags,
    excludeFromReports: input.excludeFromReports,
  }
}

/** Pagar a fatura é uma transferência da conta escolhida para o cartão. */
export function planPayCard(input: PayCardInput, catalog: Catalog): CreateTransactionInput {
  const card = requireAccount(catalog, input.cardId, 'O cartão')
  if (card.kind !== 'credit_card') throw new InputError(`"${card.name}" não é um cartão de crédito.`)
  const from = requireAccount(catalog, input.fromAccountId, 'A conta de pagamento')
  if (from.id === card.id) throw new InputError('Escolha uma conta diferente do cartão para pagar a fatura.')
  return {
    kind: 'transfer',
    date: input.date,
    accountId: from.id,
    toAccountId: card.id,
    categoryId: null,
    amount: input.amount,
    description: 'Pagamento da fatura',
    tags: [],
    excludeFromReports: false,
    installments: 1,
    repeatMonthly: false,
  }
}

/**
 * Edição de uma recorrência: valor, descrição, próxima data, término e se está
 * ativa. Conta e categoria ficam como foram criadas. Encerrar = `active: false`
 * (o app para de gerar; os lançamentos já gerados continuam).
 */
export function planUpdateRecurrence(
  input: UpdateRecurrenceInput,
  existing: Recurrence | undefined,
  currentStamp: string | undefined,
): { recurrence: Recurrence; inactive: boolean } {
  if (!existing) throw new NotFoundError('Esta recorrência não existe mais (foi excluída?). Recarregue o app.')
  assertUnchanged(input.expectedUpdatedAt, currentStamp)
  return {
    inactive: !input.active,
    recurrence: {
      ...existing,
      description: input.description.trim(),
      amountCents: toCents(input.amount),
      nextDate: input.nextDate,
      endDate: input.endDate ?? null,
    },
  }
}
