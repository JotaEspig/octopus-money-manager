import { netValue } from './average-cost'
import type { Trade } from './types'

/**
 * Efeito da operação no CAIXA da corretora, em centavos da moeda da CONTA,
 * com sinal: compra tira (valor + taxas), venda e provento põem (valor − taxas).
 *
 * - Conta na moeda da operação (US$ numa conta em dólar): o valor nativo, sem
 *   câmbio — é o caso certo para corretora no exterior; a conversão acontece
 *   no câmbio (transferência real → dólar) do Finanças.
 * - Conta em reais e operação em dólar: converte pelo câmbio da operação
 *   (`fxRate`). Aproximado — o câmbio da remessa não é o da compra.
 * - Conta em dólar e operação em reais não existe (`createTrade` recusa).
 *
 * É a única regra de quanto dinheiro uma operação move — o Finanças só a
 * transforma em lançamento (`src/domain/trade-entries.ts`).
 */
export function tradeCashCents(trade: Trade, accountCurrency = 'BRL'): number {
  const rate = accountCurrency === trade.currency ? 1 : trade.fxRate || 1
  const cents = Math.round(netValue(trade) * rate * 100)
  return trade.kind === 'buy' ? -cents : cents
}
