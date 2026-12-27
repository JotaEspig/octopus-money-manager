import type { Transaction } from './types'

/**
 * Operações do Investimentos vistas pelo Finanças.
 *
 * Cada operação ligada a uma conta de investimento (o caixa da corretora) vira
 * um AJUSTE nessa conta: compra negativo, venda e provento positivo. Ajuste
 * porque não é renda nem gasto — é dinheiro virando ativo (ou voltando): o
 * patrimônio de Finanças cai na compra e a carteira sobe o mesmo tanto, sem
 * dupla contagem na Visão geral. Pelo mesmo motivo não aparece em receitas e
 * despesas dos relatórios.
 *
 * O aporte em si é uma transferência comum do banco para a conta da corretora.
 *
 * Projeção, não registro: nada disto está na tabela `transactions`. O id
 * `trade:<id>` não colide com os UUIDs do ledger.
 */

/** O que o Finanças precisa saber de uma operação — o valor já vem calculado pela carteira. */
export interface TradeCashMove {
  tradeId: string
  date: string
  accountId: string
  /** Efeito no caixa, com sinal (`tradeCashCents` em `src/investments/domain/cash.ts`). */
  cents: number
  description: string
}

export const TRADE_ENTRY_PREFIX = 'trade:'

export function tradeEntries(moves: readonly TradeCashMove[]): Transaction[] {
  return moves
    .filter((m) => m.cents !== 0)
    .map((m) => ({
      id: `${TRADE_ENTRY_PREFIX}${m.tradeId}`,
      kind: 'adjustment',
      date: m.date,
      accountId: m.accountId,
      toAccountId: null,
      categoryId: null,
      amountCents: m.cents,
      description: m.description,
      tags: [],
      installment: null,
      recurrenceId: null,
      excludeFromReports: false,
      sourceUids: [],
      tradeId: m.tradeId,
    }))
}

/** Junta as operações ao ledger, na ordem de data (estável: o ledger vem antes no mesmo dia). */
export function withTradeEntries(ledger: readonly Transaction[], moves: readonly TradeCashMove[]): Transaction[] {
  const entries = tradeEntries(moves)
  if (entries.length === 0) return [...ledger]
  return [...ledger, ...entries].sort((a, b) => a.date.localeCompare(b.date))
}
