/**
 * Datas do domínio são strings `YYYY-MM-DD` no relógio de parede do usuário.
 * O Sheets não tem data com fuso, então guardar assim evita a ambiguidade.
 */

export const DEFAULT_TIME_ZONE = 'America/Sao_Paulo'

/** Epoch em ms → `YYYY-MM-DD` no fuso informado (dia que o usuário viu no celular). */
export function localDate(epochMs: number, timeZone = DEFAULT_TIME_ZONE): string {
  // `sv-SE` formata como ISO (YYYY-MM-DD) e respeita o fuso.
  return new Date(epochMs).toLocaleDateString('sv-SE', { timeZone })
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

export function parseDate(iso: string): { year: number; month: number; day: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!m) throw new Error(`Data inválida: ${iso}`)
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) }
}

export function formatDate(year: number, month: number, day: number): string {
  return `${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${day
    .toString()
    .padStart(2, '0')}`
}

/** Soma meses preservando o dia; 31/jan + 1 mês = 28 ou 29/fev (nunca transborda). */
export function addMonths(iso: string, months: number): string {
  const { year, month, day } = parseDate(iso)
  const index = year * 12 + (month - 1) + months
  const y = Math.floor(index / 12)
  const m = (index % 12) + 1
  return formatDate(y, m, Math.min(day, daysInMonth(y, m)))
}

/** `YYYY-MM` de uma data. */
export function monthOf(iso: string): string {
  return iso.slice(0, 7)
}

/**
 * Fuso detectado da máquina (a planilha deve viver no fuso de quem a lê, senão
 * `=NOW()` mostra a hora errada). Cai em `America/Sao_Paulo` se não souber.
 */
export function resolveTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_TIME_ZONE
  } catch {
    return DEFAULT_TIME_ZONE
  }
}

/** Soma dias a uma data `AAAA-MM-DD` (negativo volta). Em UTC: não sofre com horário de verão. */
export function addDays(iso: string, days: number): string {
  const { year, month, day } = parseDate(iso)
  const d = new Date(Date.UTC(year, month - 1, day + days))
  return formatDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
}

/** Dia da semana de uma data: 0 = domingo … 6 = sábado. */
export function weekdayOf(iso: string): number {
  const { year, month, day } = parseDate(iso)
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay()
}

/** Dias de `from` até `to` (positivo se `to` é depois). Em UTC: não sofre com horário de verão. */
export function daysBetween(from: string, to: string): number {
  const a = parseDate(from)
  const b = parseDate(to)
  return Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86_400_000)
}
