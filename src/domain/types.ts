/**
 * Modelo do domínio — independente de onde os dados vivem (banco, backup, arquivo).
 * Valores em centavos inteiros; datas `YYYY-MM-DD` no fuso do usuário.
 */

export type AccountKind =
  | 'cash'
  | 'account'
  | 'credit_card'
  | 'debit_card'
  | 'savings'
  | 'loan'
  | 'prepaid'
  | 'investment'
  | 'overdraft'
  | 'insurance'
  | 'other'

export interface Account {
  id: string
  name: string
  kind: AccountKind
  /** Nome do grupo como o usuário vê (ex.: "Savings"). */
  groupName: string
  /** Só cartão de crédito: dia em que a fatura fecha. */
  closingDay: number | null
  /** Só cartão de crédito: dia de vencimento. */
  dueDay: number | null
  /** Cartão de débito: conta onde as compras são debitadas. */
  linkedAccountId: string | null
  order: number
  /** ISO 4217. Saldo, extrato e lançamentos da conta ficam nesta moeda. */
  currency: string
}

export interface Category {
  id: string
  name: string
  type: 'income' | 'expense'
  parentId: string | null
  order: number
}

/**
 * - `income` / `expense`: valor sempre positivo; o sinal vem do tipo.
 * - `transfer`: `accountId` → `toAccountId`. Pagar fatura é transferência
 *   para a conta do cartão. Entre contas de moedas diferentes é CÂMBIO:
 *   `amountCents` sai na moeda da origem, `toAmountCents` entra na do destino.
 * - `adjustment`: correção de saldo (não é renda nem gasto). Valor COM sinal.
 */
export type TransactionKind = 'income' | 'expense' | 'transfer' | 'adjustment'

export interface Installment {
  groupId: string
  number: number
  total: number
}

export interface Transaction {
  id: string
  kind: TransactionKind
  /** Dia local, `YYYY-MM-DD`. */
  date: string
  accountId: string
  toAccountId: string | null
  categoryId: string | null
  /** Na moeda da conta `accountId`. */
  amountCents: number
  /** Só câmbio: quanto entra no destino, na moeda dele. Ausente = `amountCents`. */
  toAmountCents?: number
  /**
   * Receita/despesa de conta em moeda estrangeira convertida para reais pela
   * cotação do dia (`withBrlAmounts` em `fx.ts`). É o que os relatórios somam.
   * Ausente em conta em reais.
   */
  brlCents?: number
  description: string
  tags: string[]
  installment: Installment | null
  /** Regra de recorrência que gerou este lançamento. */
  recurrenceId: string | null
  /** Fora de gráficos e totais (resgate, reembolso de amigo, ajuste manual). Não altera saldo. */
  excludeFromReports: boolean
  /** uids originais do backup — tornam a reimportação idempotente. */
  sourceUids: string[]
  /**
   * Lançamento CALCULADO a partir de uma operação do Investimentos
   * (`src/domain/trade-entries.ts`): não existe na tabela de lançamentos, não
   * se edita nem se apaga por aqui — muda-se a operação.
   */
  tradeId?: string
}

export type RecurrenceFrequency = 'monthly' | 'unknown'

export interface Recurrence {
  id: string
  kind: Exclude<TransactionKind, 'adjustment'>
  frequency: RecurrenceFrequency
  accountId: string
  toAccountId: string | null
  categoryId: string | null
  amountCents: number
  description: string
  nextDate: string
  endDate: string | null
}
