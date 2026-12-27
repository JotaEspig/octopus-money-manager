'use client'

import { useMemo, useState } from 'react'
import { CATEGORY_COLORS, Donut, LineChart, MonthlyBars, colorForIndex } from '@/components/charts'
import { useApp } from '@/components/data-provider'
import { Empty, Money, MonthNav, Panel, Segmented, StatCard } from '@/components/ui'
import { categoryBreakdown, monthlySeries, monthSummary, netWorthSeries } from '@/domain/reports'

/** Estatísticas: categorias do mês, receitas × despesas e patrimônio ao longo do tempo. */
export default function StatsPage() {
  const { data, month, setMonth } = useApp()
  const [kind, setKind] = useState<'expense' | 'income'>('expense')

  const txs = data?.transactions
  const categories = data?.categories
  const breakdown = useMemo(() => (txs && categories ? categoryBreakdown(txs, categories, month, kind) : null), [txs, categories, month, kind])
  const bars = useMemo(() => (txs ? monthlySeries(txs, month, 12) : []), [txs, month])
  const worth = useMemo(() => (txs && data ? netWorthSeries(txs, month, 24, { accounts: data.accounts, fx: data.fx }) : []), [txs, data, month])
  const summary = useMemo(() => (txs ? monthSummary(txs, month) : null), [txs, month])

  if (!data || !breakdown || !summary) return null

  // A rosca tem poucas cores: o excedente vira "Outras" (a lista ao lado mostra todas).
  const max = CATEGORY_COLORS.length
  const slices =
    breakdown.slices.length > max
      ? [
          ...breakdown.slices.slice(0, max - 1).map((s) => ({ label: s.name, cents: s.cents })),
          { label: 'Outras', cents: breakdown.slices.slice(max - 1).reduce((s, x) => s + x.cents, 0) },
        ]
      : breakdown.slices.map((s) => ({ label: s.name, cents: s.cents }))

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MonthNav month={month} current={data.today.slice(0, 7)} onChange={setMonth} />
        <Segmented
          className="w-64"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'expense', label: 'Despesas', tone: 'expense' },
            { value: 'income', label: 'Receitas', tone: 'income' },
          ]}
        />
      </div>

      <div className="grid grid-cols-3 gap-4">
        <StatCard label="Receitas">
          <Money cents={summary.incomeCents} tone="income" />
        </StatCard>
        <StatCard label="Despesas">
          <Money cents={summary.expenseCents} tone="expense" />
        </StatCard>
        <StatCard label="Resultado">
          <Money cents={summary.balanceCents} tone="auto" />
        </StatCard>
      </div>

      <div className="grid grid-cols-2 items-start gap-5">
        <Panel title={kind === 'expense' ? 'Despesas por categoria' : 'Receitas por categoria'}>
          {breakdown.totalCents === 0 ? (
            <Empty>Sem {kind === 'expense' ? 'despesas' : 'receitas'} neste mês.</Empty>
          ) : (
            <div className="flex flex-col gap-5">
              <div className="flex justify-center">
                <Donut slices={slices} size={220} />
              </div>
              <ul className="text-sm">
                {breakdown.slices.map((s, i) => (
                  <li key={s.id ?? 'none'}>
                    <details className="group">
                      <summary className="flex cursor-pointer list-none items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-surface-sunken/60">
                        <span className="size-2.5 shrink-0 rounded-full" style={{ background: colorForIndex(Math.min(i, max - 1)) }} />
                        <span className="min-w-0 flex-1 truncate">{s.name}</span>
                        <span className="tabular w-14 text-right text-xs text-ink-muted">{(s.share * 100).toFixed(1).replace('.', ',')}%</span>
                        <Money cents={s.cents} className="w-28 text-right font-medium" />
                      </summary>
                      {s.children.length > 0 ? (
                        <ul className="mb-1 ml-7 border-l border-border pl-3 text-xs text-ink-muted">
                          {s.children.map((c) => (
                            <li key={c.id} className="flex justify-between py-0.5">
                              <span className="truncate">{c.name}</span>
                              <Money cents={c.cents} />
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </details>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>

        <div className="flex flex-col gap-5">
          <Panel title="Receitas × despesas — últimos 12 meses">
            <MonthlyBars points={bars} />
            <div className="mt-2 flex justify-center gap-5 text-xs text-ink-muted">
              <span className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-sm bg-positive" /> Receitas
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-sm bg-negative" /> Despesas
              </span>
            </div>
          </Panel>

          <Panel title="Patrimônio líquido — últimos 24 meses">
            <LineChart points={worth} />
          </Panel>
        </div>
      </div>
    </div>
  )
}
