import { describe, expect, it } from 'vitest'
import { accountBalances, effectOn } from './balances'
import { accountStatement } from './reports'
import type { Account, Transaction } from './types'

let n = 0
const tx = (p: Partial<Transaction> & Pick<Transaction, 'kind' | 'date' | 'accountId' | 'amountCents'>): Transaction => ({
  id: `t${++n}`, toAccountId: null, categoryId: null, description: '', tags: [], installment: null, recurrenceId: null,
  excludeFromReports: false, sourceUids: [], ...p,
})
const acct = (id: string): Account => ({ id, name: id, kind: 'account', groupName: '', closingDay: null, dueDay: null, linkedAccountId: null, order: 0, currency: 'BRL' })

const txs = [
  tx({ kind: 'income', date: '2026-11-30', accountId: 'bank', amountCents: 1000_00 }),
  tx({ kind: 'expense', date: '2026-12-02', accountId: 'bank', amountCents: 50_00 }),
  tx({ kind: 'transfer', date: '2026-12-02', accountId: 'bank', toAccountId: 'save', amountCents: 200_00 }),
  tx({ kind: 'transfer', date: '2026-12-05', accountId: 'save', toAccountId: 'bank', amountCents: 30_00 }),
  tx({ kind: 'expense', date: '2026-12-05', accountId: 'bank', amountCents: 9_00, excludeFromReports: true }),
  tx({ kind: 'adjustment', date: '2026-12-07', accountId: 'bank', amountCents: -1_00 }),
  tx({ kind: 'expense', date: '2026-12-07', accountId: 'other', amountCents: 999_00 }),
  tx({ kind: 'income', date: '2027-01-02', accountId: 'bank', amountCents: 5_00 }),
]

describe('extrato de uma conta', () => {
  it('effectOn usa o ponto de vista da conta e bate com accountBalances', () => {
    const transfer = txs[2]!
    expect(effectOn(transfer, 'bank')).toBe(-200_00)
    expect(effectOn(transfer, 'save')).toBe(200_00)
    expect(effectOn(transfer, 'other')).toBe(0)
    const balances = accountBalances([acct('bank'), acct('save'), acct('other')], txs)
    for (const id of ['bank', 'save', 'other']) expect(txs.reduce((s, t) => s + effectOn(t, id), 0)).toBe(balances.get(id))
  })

  it('saldo inicial, entradas, saídas e saldo no fim de cada dia', () => {
    const s = accountStatement('bank', txs, '2026-12')
    expect(s.openingCents).toBe(1000_00)
    expect(s.inCents).toBe(30_00)
    expect(s.outCents).toBe(50_00 + 200_00 + 9_00 + 1_00)
    expect(s.closingCents).toBe(1000_00 - 50_00 - 200_00 + 30_00 - 9_00 - 1_00)
    // Mais recente primeiro, saldo do FIM do dia.
    expect(s.days.map((d) => [d.date, d.closingCents])).toEqual([
      ['2026-12-07', 770_00],
      ['2026-12-05', 771_00],
      ['2026-12-02', 750_00],
    ])
    // Fora dos relatórios continua mexendo no saldo; lançamento de outra conta não entra.
    expect(s.days.flatMap((d) => d.items).some((i) => i.transaction.accountId === 'other')).toBe(false)
  })

  it('o saldo final bate com accountBalances no último dia do mês', () => {
    const s = accountStatement('bank', txs, '2026-12')
    expect(s.closingCents).toBe(accountBalances([acct('bank')], txs, '2026-12-31').get('bank'))
  })

  it('mês sem movimento: só o saldo carregado', () => {
    const s = accountStatement('save', txs, '2027-01')
    expect(s).toMatchObject({ openingCents: 170_00, closingCents: 170_00, days: [] })
  })
})
