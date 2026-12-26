import { describe, expect, it } from 'vitest'
import type { Account, Transaction } from '@/domain/types'
import { compareFinance, compareHistory, comparePositions } from './compare'
import type { Position } from '@/investments/domain/types'

const acct: Account = { id: 'a', name: 'A', kind: 'account', groupName: '', closingDay: null, dueDay: null, linkedAccountId: null, order: 0, currency: 'BRL' }
const tx = (id: string, amountCents: number, tags: string[] = []): Transaction => ({
  id, kind: 'income', date: '2026-12-01', accountId: 'a', toAccountId: null, categoryId: null, amountCents, description: '', tags, installment: null, recurrenceId: null, excludeFromReports: false, sourceUids: [],
})
const side = (txs: Transaction[]) => ({ accounts: [acct], categories: [], transactions: txs, recurrences: [], archivedAccountIds: new Set<string>(), archivedCategoryIds: new Set<string>(), inactiveRecurrenceIds: new Set<string>() })

describe('conferência', () => {
  it('iguais (tags em outra ordem não contam) passam', () => {
    const checks = compareFinance(side([tx('t1', 100, ['a', 'b'])]), side([tx('t1', 100, ['b', 'a'])]), '2026-12-26')
    expect(checks.every((c) => c.ok)).toBe(true)
  })

  it('valor diferente bloqueia e diz qual lançamento e qual saldo', () => {
    const checks = compareFinance(side([tx('t1', 100)]), side([tx('t1', 101)]), '2026-12-26')
    expect(checks.find((c) => c.label === 'Lançamentos')).toMatchObject({ ok: false, blocking: true, detail: 't1 difere' })
    expect(checks.find((c) => c.label === 'Saldo de cada conta hoje')).toMatchObject({ ok: false, detail: 'a' })
  })

  it('lançamento faltando no banco é apontado', () => {
    expect(compareFinance(side([tx('t1', 1), tx('t2', 1)]), side([tx('t1', 1)]), '2026-12-26').find((c) => c.label === 'Lançamentos')!.detail).toBe('t2 não está no banco')
  })

  it('posição tem de bater; valor de mercado só informa', () => {
    const p = { symbol: 'X', quantity: 10, totalCostBRL: 100, avgPriceNative: 10, marketValueBRL: 120 } as Position
    const [pos, value] = comparePositions([p], [{ ...p, marketValueBRL: 130 }])
    expect(pos!.ok).toBe(true)
    expect(value).toMatchObject({ ok: false, blocking: false })
    expect(comparePositions([p], [{ ...p, quantity: 9 }])[0]!.ok).toBe(false)
  })

  it('histórico: mediana da diferença nas datas da aba', () => {
    const c = compareHistory([{ date: 'd1', totalBRL: 100 }, { date: 'd2', totalBRL: 200 }, { date: 'd3', totalBRL: 300 }], new Map([['d1', 100], ['d2', 202], ['d3', 330]]))
    expect(c.detail).toContain('mediana 1.00%')
    expect(c.blocking).toBe(false)
  })
})
