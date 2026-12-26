import { describe, expect, it } from 'vitest'
import type { Account, Transaction } from '@/domain/types'
import { buildOverview, type FinanceInput, type InvestmentsInput } from './overview'

const acct = (id: string, kind: Account['kind']): Account => ({
  id, name: id, kind, groupName: '', closingDay: null, dueDay: null, linkedAccountId: null, order: 0, currency: 'BRL',
})

let n = 0
const tx = (p: Partial<Transaction> & Pick<Transaction, 'kind' | 'date' | 'accountId' | 'amountCents'>): Transaction => ({
  id: `t${++n}`, toAccountId: null, categoryId: null, description: '', tags: [], installment: null, recurrenceId: null,
  excludeFromReports: false, sourceUids: [], ...p,
})

const finance: FinanceInput = {
  accounts: [acct('bank', 'account'), acct('reserve', 'savings'), acct('broker', 'investment'), acct('card', 'credit_card')],
  archivedAccountIds: new Set(),
  transactions: [
    tx({ kind: 'income', date: '2026-10-05', accountId: 'bank', amountCents: 5000_00 }),
    tx({ kind: 'transfer', date: '2026-10-06', accountId: 'bank', toAccountId: 'reserve', amountCents: 2000_00 }),
    tx({ kind: 'transfer', date: '2026-11-06', accountId: 'bank', toAccountId: 'broker', amountCents: 1000_00 }),
    tx({ kind: 'expense', date: '2026-12-10', accountId: 'card', amountCents: 300_00 }),
    // Futuro: não é saldo de hoje.
    tx({ kind: 'expense', date: '2026-12-30', accountId: 'bank', amountCents: 100_00 }),
  ],
}

const investments: InvestmentsInput = {
  totalBRL: 10_500.5,
  byClass: [
    { label: 'Renda Fixa', valueBRL: 8000 },
    { label: 'Ações Exterior', valueBRL: 2500.5 },
    { label: 'FIIs', valueBRL: 0 },
  ],
  history: [
    { date: '2026-10-15', totalBRL: 9000 },
    { date: '2026-10-31', totalBRL: 9100 },
    // Novembro sem snapshot.
  ],
}

const TODAY = '2026-12-25'

describe('visão geral', () => {
  it('soma as duas planilhas; conta investimento entra no total', () => {
    const o = buildOverview(finance, investments, TODAY, 4)
    // 5000 − 300 do cartão; a despesa do dia 30 ainda não aconteceu.
    expect(o.financeCents).toBe(4700_00)
    expect(o.investmentsCents).toBe(10_500_50)
    expect(o.totalCents).toBe(15_200_50)
    expect(o.debtsCents).toBe(-300_00)
  })

  it('composição por grupo de conta e por classe, só o positivo, maior primeiro', () => {
    const o = buildOverview(finance, investments, TODAY, 4)
    expect(o.composition).toEqual([
      { module: 'investments', label: 'Renda Fixa', cents: 8000_00 },
      { module: 'investments', label: 'Ações Exterior', cents: 2500_50 },
      // Empate mantém a ordem das contas.
      { module: 'finance', label: 'Contas', cents: 2000_00 },
      { module: 'finance', label: 'Poupança/Reserva', cents: 2000_00 },
      { module: 'finance', label: 'Conta investimento', cents: 1000_00 },
    ])
  })

  it('histórico: último snapshot do mês; mês sem snapshot não vira zero; mês corrente é o valor de agora', () => {
    const o = buildOverview(finance, investments, TODAY, 4)
    expect(o.series.map((p) => p.month)).toEqual(['2026-09', '2026-10', '2026-11', '2026-12'])
    expect(o.series[0]).toEqual({ month: '2026-09', financeCents: null, investmentsCents: null, totalCents: null })
    expect(o.series[1]).toEqual({ month: '2026-10', financeCents: 5000_00, investmentsCents: 9100_00, totalCents: 14_100_00 })
    expect(o.series[2]).toEqual({ month: '2026-11', financeCents: 5000_00, investmentsCents: null, totalCents: null })
    expect(o.series[3]).toEqual({ month: '2026-12', financeCents: 4700_00, investmentsCents: 10_500_50, totalCents: 15_200_50 })
  })

  it('módulo sem planilha não entra, nem como zero', () => {
    const onlyFinance = buildOverview(finance, null, TODAY, 2)
    expect(onlyFinance.investmentsCents).toBeNull()
    expect(onlyFinance.totalCents).toBe(4700_00)
    expect(onlyFinance.series[1]).toEqual({ month: '2026-12', financeCents: 4700_00, investmentsCents: null, totalCents: 4700_00 })

    const onlyInvestments = buildOverview(null, investments, TODAY, 3)
    expect(onlyInvestments.financeCents).toBeNull()
    expect(onlyInvestments.flows).toEqual([])
    expect(onlyInvestments.series[0]!.totalCents).toBe(9100_00)
  })

  it('fluxo: receitas e despesas dos últimos 12 meses', () => {
    const o = buildOverview(finance, investments, TODAY, 4)
    expect(o.flows).toHaveLength(12)
    expect(o.flows.at(-3)).toEqual({ month: '2026-10', incomeCents: 5000_00, expenseCents: 0 })
  })
})
