import type { Account, Transaction } from './types'

/**
 * Saldo por conta — SEMPRE projeção do ledger, nunca campo guardado.
 *
 * - receita soma, despesa subtrai, ajuste soma (tem sinal);
 * - transferência tira da origem e põe no destino (câmbio: cada lado na sua
 *   moeda — o saldo é SEMPRE na moeda da conta);
 * - cartão de crédito fica NEGATIVO quando há dívida; pagar a fatura é uma
 *   transferência para ele e o leva de volta a zero.
 *
 * `asOf` (inclusive) deixa de fora o que ainda vai acontecer — parcelas e
 * recorrências futuras já existem no ledger, mas não são saldo de hoje.
 */
export function accountBalances(
  accounts: readonly Account[],
  transactions: readonly Transaction[],
  asOf?: string,
): Map<string, number> {
  const balances = new Map<string, number>(accounts.map((a) => [a.id, 0]))
  const add = (id: string, cents: number) => balances.set(id, (balances.get(id) ?? 0) + cents)

  for (const t of transactions) {
    if (asOf !== undefined && t.date > asOf) continue
    switch (t.kind) {
      case 'income':
      case 'adjustment':
        add(t.accountId, t.amountCents)
        break
      case 'expense':
        add(t.accountId, -t.amountCents)
        break
      case 'transfer':
        add(t.accountId, -t.amountCents)
        if (t.toAccountId) add(t.toAccountId, creditedCents(t))
        break
    }
  }
  return balances
}

/**
 * Efeito de UM lançamento no saldo de UMA conta, em centavos (0 se não a
 * envolve). Mesma regra de `accountBalances`, do ponto de vista da conta —
 * é o sinal que aparece no extrato do banco: transferência que sai é negativa,
 * a que entra é positiva. `excludeFromReports` não muda saldo.
 */
export function effectOn(t: Transaction, accountId: string): number {
  let cents = 0
  if (t.accountId === accountId) {
    if (t.kind === 'income' || t.kind === 'adjustment') cents += t.amountCents
    else cents -= t.amountCents // despesa e transferência que sai
  }
  if (t.kind === 'transfer' && t.toAccountId === accountId) cents += creditedCents(t)
  return cents
}

/** O que a transferência põe no destino: no câmbio, o valor na moeda dele. */
export function creditedCents(t: Transaction): number {
  return t.toAmountCents ?? t.amountCents
}
