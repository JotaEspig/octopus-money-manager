import { describe, expect, it } from 'vitest'
import { addMonthsKeepingDay, dueOccurrences, occurrenceId, planOccurrences } from './recurrences'
import type { Recurrence } from './types'

const rule = (o: Partial<Recurrence> = {}): Recurrence => ({
  id: 'r1', kind: 'expense', frequency: 'monthly', accountId: 'card', toAccountId: null, categoryId: 'music', amountCents: 1290, description: 'spotify', nextDate: '2026-11-02', endDate: null, ...o,
})

describe('recorrências', () => {
  it('soma meses sem transbordar o dia, a partir da âncora', () => {
    expect(addMonthsKeepingDay('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonthsKeepingDay('2028-01-31', 1)).toBe('2028-02-29')
    expect(addMonthsKeepingDay('2026-01-31', 2)).toBe('2026-03-31')
    expect(addMonthsKeepingDay('2026-12-15', 1)).toBe('2027-01-15')
  })

  it('3 semanas fechado: gera o que venceu e avança a próxima data', () => {
    expect(planOccurrences('2026-11-02', null, '2026-12-26')).toEqual({ dates: ['2026-11-02', '2026-12-02'], next: '2027-01-02', finished: false })
  })

  it('respeita o término e o teto', () => {
    expect(planOccurrences('2026-01-10', '2026-02-10', '2026-12-26')).toEqual({ dates: ['2026-01-10', '2026-02-10'], next: '2026-03-10', finished: true })
    expect(planOccurrences('2020-01-01', null, '2026-12-26', 3).dates).toHaveLength(3)
  })

  it('não recria ocorrência que já existe (nem excluída) e ignora regra inativa', () => {
    const due = dueOccurrences(
      [rule(), rule({ id: 'r2', nextDate: '2026-12-01' })],
      new Set(['r2']),
      new Set([occurrenceId('r1', '2026-11-02')]),
      '2026-12-26',
    )
    expect(due.transactions.map((t) => t.id)).toEqual(['r1_2026-12-02_1'])
    expect(due.transactions[0]).toMatchObject({ date: '2026-12-02', amountCents: 1290, recurrenceId: 'r1', accountId: 'card', categoryId: 'music' })
    expect(due.updates).toEqual([{ recurrence: rule({ nextDate: '2027-01-02' }), active: true }])
  })

  it('nada vencido: nem lançamento nem atualização', () => {
    expect(dueOccurrences([rule({ nextDate: '2027-01-02' })], new Set(), new Set(), '2026-12-26')).toEqual({ transactions: [], updates: [] })
  })
})
