import { parseDate } from './dates'

const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const MONTHS_LONG = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']

/** `2026-12` → `Dezembro de 2026` (só a inicial maiúscula: `capitalize` do CSS poria "De"). */
export function monthTitle(month: string): string {
  const [y, m] = month.split('-').map(Number)
  const name = MONTHS_LONG[(m ?? 1) - 1] ?? ''
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} de ${y}`
}

/** `2026-12` → `dez/26`. */
export function monthShort(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return `${MONTHS_SHORT[(m ?? 1) - 1]}/${String(y).slice(2)}`
}

/** `2026-12-20` → `20 dez, dom`. Dia da semana calculado em UTC: a data já é o dia local. */
export function dayTitle(iso: string): string {
  const { year, month, day } = parseDate(iso)
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]
  return `${String(day).padStart(2, '0')} ${MONTHS_SHORT[month - 1]}, ${weekday}`
}

/** `2026-12-20` → `20/12/2026`. */
export function dateBR(iso: string): string {
  const { year, month, day } = parseDate(iso)
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`
}

/** `2026-12-20` → `20/12`. */
export function dayMonth(iso: string): string {
  return dateBR(iso).slice(0, 5)
}

/** Valor em reais sem o símbolo (para campos de entrada): 2590 → "25,90". */
export function toInputMoney(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',')
}

/** `2026-12` → `Dezembro` (só o nome do mês). */
export function monthName(month: string): string {
  const m = Number(month.slice(5, 7))
  const name = MONTHS_LONG[m - 1] ?? ''
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`
}
