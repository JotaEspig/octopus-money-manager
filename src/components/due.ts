'use client'

import { useMemo } from 'react'
import { cardSummary, dueInfo, type CardSummary, type DueInfo } from '@/domain/card'
import type { Account } from '@/domain/types'
import { dateBR } from '@/lib/format'
import { useApp } from './data-provider'

export interface CardDue {
  card: Account
  summary: CardSummary
  due: DueInfo
}

/**
 * Cartões de crédito ativos e já usados, com o resumo e a situação do vencimento.
 * O destaque de vencimento existe SÓ no app: a planilha não destaca nada.
 */
export function useCardDues(): CardDue[] {
  const { data, archivedIds } = useApp()
  return useMemo(() => {
    if (!data) return []
    const used = new Set(data.transactions.map((t) => t.accountId))
    return data.accounts
      .filter((a) => a.kind === 'credit_card' && a.closingDay !== null && a.dueDay !== null && !archivedIds.has(a.id) && used.has(a.id))
      .map((card) => {
        const summary = cardSummary(card, data.transactions, data.today)
        return { card, summary, due: dueInfo(summary, data.today) }
      })
  }, [data, archivedIds])
}

/** Precisa de destaque: venceu, vence hoje ou vence em poucos dias. */
export const needsAttention = (d: CardDue): boolean => d.due.state === 'overdue' || d.due.state === 'today' || d.due.state === 'soon'

/** Texto curto do vencimento: "Vencida há 10 dias", "Vence hoje", "Vence amanhã"… */
export function dueLabel({ state, days, dueOn }: DueInfo): string {
  if (state === 'overdue') return days === -1 ? 'Venceu ontem' : `Vencida há ${-days} dias`
  if (state === 'today') return 'Vence hoje'
  if (days === 1) return 'Vence amanhã'
  if (state === 'soon') return `Vence em ${days} dias`
  return `Vence em ${dateBR(dueOn).slice(0, 5)}`
}

/** Classes do destaque: vermelho para vencida/hoje, âmbar para "em breve". */
export function dueTone(state: DueInfo['state']): string {
  if (state === 'overdue' || state === 'today') return 'border-negative/50 bg-negative/10'
  if (state === 'soon') return 'border-warning/50 bg-warning/10'
  return 'border-transparent'
}
