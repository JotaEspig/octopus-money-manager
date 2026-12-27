/**
 * Dinheiro é sempre inteiro em centavos dentro do domínio.
 * Float só existe na borda: ao ler texto de backup/importação e ao exibir.
 */

/** "105.05" | 105.05 → 10505. Recusa lixo em vez de virar NaN silencioso. */
export function toCents(value: string | number): number {
  const n = typeof value === 'number' ? value : Number(value.trim().replace(',', '.'))
  if (!Number.isFinite(n)) throw new Error(`Valor monetário inválido: ${JSON.stringify(value)}`)
  return Math.round(n * 100)
}

/**
 * Valor como a pessoa digita ou o Sheets devolve: número (já em reais) ou texto
 * brasileiro ("1.234,56", "R$ 10,50"). Texto sem vírgula é lido como ponto decimal.
 */
export function parseMoneyInput(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value * 100) : null
  if (typeof value !== 'string') return null
  let s = value.replace(/R\$|\s/g, '')
  if (s === '') return null
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
  return /^-?\d+(\.\d+)?$/.test(s) ? Math.round(Number(s) * 100) : null
}

export function formatBRL(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  const reais = Math.trunc(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${sign}R$ ${reais},${(abs % 100).toString().padStart(2, '0')}`
}

/** Símbolo de cada moeda de conta; as outras aparecem pelo código ISO. */
const SYMBOLS: Record<string, string> = { BRL: 'R$', USD: 'US$' }

/** Como `formatBRL`, na moeda dada: `US$ 1.234,56`. */
export function formatMoney(cents: number, currency = 'BRL'): string {
  if (currency === 'BRL') return formatBRL(cents)
  return formatBRL(cents).replace('R$', SYMBOLS[currency] ?? currency)
}

/**
 * Divide `totalCents` em `parts` parcelas inteiras que SOMAM exatamente o total.
 * O resto vai para as primeiras parcelas (1 centavo cada), como o banco faz.
 */
export function splitCents(totalCents: number, parts: number): number[] {
  if (!Number.isInteger(parts) || parts < 1) throw new Error('Número de parcelas inválido')
  const base = Math.trunc(totalCents / parts)
  const remainder = totalCents - base * parts
  return Array.from({ length: parts }, (_, i) => base + (i < remainder ? 1 : 0))
}
