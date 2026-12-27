import { describe, expect, it } from 'vitest'
import { accountBalances, effectOn } from './balances'
import { fxRate, fxTableWithFallback, impliedRates, reportCents, toBrlCents, withBrlAmounts, type FxTable } from './fx'
import { accountOverview, monthSummary, netWorthSeries } from './reports'
import type { Account, Transaction } from './types'

const acc = (id: string, currency = 'BRL'): Account => ({ id, name: id, kind: 'investment', groupName: '', closingDay: null, dueDay: null, linkedAccountId: null, order: 0, currency })
const tx = (p: Partial<Transaction>): Transaction => ({
  id: 'x', kind: 'income', date: '2026-12-01', accountId: 'real', toAccountId: null, categoryId: null, amountCents: 0,
  description: '', tags: [], installment: null, recurrenceId: null, excludeFromReports: false, sourceUids: [], ...p,
})

const accounts = [acc('real'), acc('dolar', 'USD')]
const ptax: FxTable = { USD: [{ date: '2026-11-30', rate: 5 }, { date: '2026-12-15', rate: 6 }] }

// R$ 5.100 viram US$ 1.000 (taxa 5,10), e US$ 200 saem numa compra.
const ledger = [
  tx({ id: 'aporte', kind: 'income', amountCents: 600000 }),
  tx({ id: 'cambio', kind: 'transfer', date: '2026-12-02', toAccountId: 'dolar', amountCents: 510000, toAmountCents: 100000 }),
  tx({ id: 'compra', kind: 'adjustment', date: '2026-12-03', accountId: 'dolar', amountCents: -20000 }),
]

describe('cotação', () => {
  it('a do dia ou a última antes; antes da primeira, a primeira; real é 1', () => {
    expect(fxRate(ptax, 'USD', '2026-12-10')).toBe(5)
    expect(fxRate(ptax, 'USD', '2026-12-15')).toBe(6)
    expect(fxRate(ptax, 'USD', '2026-01-01')).toBe(5)
    expect(fxRate(ptax, 'BRL', '2026-01-01')).toBe(1)
    expect(fxRate({}, 'USD', '2026-12-10')).toBeNull()
    expect(toBrlCents({}, 'USD', 100, '2026-12-10')).toBe(0)
  })

  it('sem PTAX, vale a taxa implícita dos câmbios lançados', () => {
    expect(impliedRates(ledger, accounts)).toEqual({ USD: [{ date: '2026-12-02', rate: 5.1 }] })
    expect(fxTableWithFallback({}, ledger, accounts).USD).toEqual([{ date: '2026-12-02', rate: 5.1 }])
    expect(fxTableWithFallback(ptax, ledger, accounts).USD).toBe(ptax.USD)
  })
})

describe('câmbio no saldo', () => {
  it('cada lado na sua moeda', () => {
    const b = accountBalances(accounts, ledger)
    expect(b.get('real')).toBe(90000)
    expect(b.get('dolar')).toBe(80000)
    expect(effectOn(ledger[1]!, 'dolar')).toBe(100000)
    expect(effectOn(ledger[1]!, 'real')).toBe(-510000)
  })

  it('o total em reais marca o dólar pela cotação da data', () => {
    const o = accountOverview(accounts, new Set(), ledger, '2026-12-20', ptax)
    expect(o.rows.find((r) => r.account.id === 'dolar')).toMatchObject({ balanceCents: 80000, balanceBrlCents: 480000 })
    expect(o.netWorthCents).toBe(90000 + 480000)
  })

  it('patrimônio do mês: saldo em dólar pela cotação do fim do mês', () => {
    const [nov, dez] = netWorthSeries(ledger, '2026-12', 2, { accounts, fx: ptax })
    expect(nov!.cents).toBeNull()
    expect(dez!.cents).toBe(90000 + 80000 * 6)
    // Sem `money` (contas só em reais), soma direto, como antes.
    expect(netWorthSeries([ledger[0]!], '2026-12', 1)[0]!.cents).toBe(600000)
  })
})

describe('relatórios em reais', () => {
  it('despesa em dólar entra pela cotação do dia dela', () => {
    const fee = tx({ id: 'taxa', kind: 'expense', date: '2026-12-16', accountId: 'dolar', amountCents: 1000 })
    const [converted] = withBrlAmounts([fee], accounts, ptax)
    expect(converted!.brlCents).toBe(6000)
    expect(reportCents(converted!)).toBe(6000)
    expect(monthSummary([converted!], '2026-12').expenseCents).toBe(6000)
    // Câmbio e ajuste não ganham conversão (não são receita/despesa).
    expect(withBrlAmounts(ledger, accounts, ptax).every((t) => t.brlCents === undefined)).toBe(true)
  })
})
