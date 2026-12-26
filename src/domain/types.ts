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
 *   para a conta do cartão.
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
  amountCents: number
  description: string
  tags: string[]
  installment: Installment | null
  /** Regra de recorrência que gerou este lançamento. */
  recurrenceId: string | null
  /** Fora de gráficos e totais (resgate, reembolso de amigo, ajuste manual). Não altera saldo. */
  excludeFromReports: boolean
  /** uids originais do backup — tornam a reimportação idempotente. */
  sourceUids: string[]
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
