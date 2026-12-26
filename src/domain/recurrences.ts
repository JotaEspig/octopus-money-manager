import type { Recurrence, Transaction } from './types'

/**
 * Geração das ocorrências de recorrências mensais — porte do `generateRecurrences`
 * do Apps Script de finanças, que deixa de existir com o banco próprio.
 *
 * Mesmas regras:
 * - Só regras ativas e mensais; a data de cada ocorrência é calculada a partir
 *   da âncora (`nextDate`), para o dia não derivar em meses curtos (31/jan →
 *   28/fev → 31/mar).
 * - ID da ocorrência `<regra>_<data>_1` — o mesmo que o app usa na primeira
 *   ocorrência (`plan.ts`). ID que já existe (mesmo EXCLUÍDO) não é recriado:
 *   apagar uma ocorrência não a faz voltar.
 * - Teto de ocorrências por regra numa execução (`MAX_CATCH_UP`).
 */

export const MAX_CATCH_UP = 36

const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()

/** Soma meses preservando o dia; 31/jan + 1 = 28 ou 29/fev (nunca transborda). */
export function addMonthsKeepingDay(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  const idx = y * 12 + (m - 1) + n
  const year = Math.floor(idx / 12)
  const month = (idx % 12) + 1
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(d, daysInMonth(year, month))).padStart(2, '0')}`
}

/** Datas vencidas até `today` (inclusive), a próxima data e se a regra terminou. */
export function planOccurrences(nextDate: string, endDate: string | null, today: string, cap = MAX_CATCH_UP): { dates: string[]; next: string; finished: boolean } {
  const dates: string[] = []
  let k = 0
  let cur = nextDate
  while (cur <= today && dates.length < cap && (!endDate || cur <= endDate)) {
    dates.push(cur)
    k += 1
    cur = addMonthsKeepingDay(nextDate, k)
  }
  return { dates, next: cur, finished: endDate !== null && cur > endDate }
}

export const occurrenceId = (ruleId: string, date: string) => `${ruleId}_${date}_1`

export interface DueOccurrences {
  transactions: Transaction[]
  /** Regras que andaram: próxima data nova e se continuam ativas. */
  updates: { recurrence: Recurrence; active: boolean }[]
}

export function dueOccurrences(
  recurrences: readonly Recurrence[],
  inactiveIds: ReadonlySet<string>,
  /** IDs de TODOS os lançamentos, inclusive excluídos. */
  existingIds: ReadonlySet<string>,
  today: string,
): DueOccurrences {
  const transactions: Transaction[] = []
  const updates: DueOccurrences['updates'] = []
  const seen = new Set(existingIds)
  for (const rule of recurrences) {
    if (inactiveIds.has(rule.id) || rule.frequency !== 'monthly' || !rule.nextDate) continue
    const plan = planOccurrences(rule.nextDate, rule.endDate, today)
    if (plan.dates.length === 0) continue
    for (const date of plan.dates) {
      const id = occurrenceId(rule.id, date)
      if (seen.has(id)) continue
      seen.add(id)
      transactions.push({
        id,
        kind: rule.kind,
        date,
        accountId: rule.accountId,
        toAccountId: rule.toAccountId,
        categoryId: rule.categoryId,
        amountCents: rule.amountCents,
        description: rule.description,
        tags: [],
        installment: null,
        recurrenceId: rule.id,
        excludeFromReports: false,
        sourceUids: [],
      })
    }
    updates.push({ recurrence: { ...rule, nextDate: plan.next }, active: !plan.finished })
  }
  return { transactions, updates }
}
