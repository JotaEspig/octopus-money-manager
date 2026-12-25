import { addMonths } from '@/lib/dates'
import { splitCents } from '@/lib/money'
import type { Transaction } from './types'

export interface NewInstallmentPurchase {
  groupId: string
  /** Prefixo dos ids; cada parcela vira `${groupId}#${n}`. */
  firstDate: string
  totalCents: number
  installments: number
  accountId: string
  categoryId: string | null
  description: string
  tags?: string[]
}

/**
 * Compra parcelada = N lançamentos de despesa, um por mês, que SOMAM o total.
 * Cada parcela cai na fatura do mês em que a data dela se encaixa; o app grava
 * todas de uma vez (um único `batchUpdate`).
 */
export function buildInstallments(p: NewInstallmentPurchase): Transaction[] {
  return splitCents(p.totalCents, p.installments).map((amountCents, i) => ({
    id: `${p.groupId}#${i + 1}`,
    kind: 'expense',
    date: addMonths(p.firstDate, i),
    accountId: p.accountId,
    toAccountId: null,
    categoryId: p.categoryId,
    amountCents,
    description: p.description,
    tags: p.tags ?? [],
    installment: { groupId: p.groupId, number: i + 1, total: p.installments },
    recurrenceId: null,
    excludeFromReports: false,
    sourceUids: [],
  }))
}
