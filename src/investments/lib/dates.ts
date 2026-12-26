import { localDate } from '@/lib/dates'

/** Datas trafegam como ISO `yyyy-mm-dd`. */

export function toISO(date: Date): string {
  return date.toISOString().slice(0, 10)
}

/**
 * Hoje no fuso do usuário (São Paulo). Era `toISO(new Date())` — em UTC, que
 * depois das 21h em Brasília já devolvia o dia seguinte.
 */
export function today(): string {
  return localDate(Date.now())
}
