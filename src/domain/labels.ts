import type { AccountKind, RecurrenceFrequency, TransactionKind } from './types'

/** Nomes que a pessoa vê para os tipos do domínio (eram as listas suspensas da planilha). */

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

/** Para comparar nomes sem diferenciar caixa e acento. */
export function normalizeLabel(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase()
}
