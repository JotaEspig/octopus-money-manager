'use client'

import type { YearSummary } from '@/domain/reports'
import { monthName } from '@/lib/format'
import { MonthlyBars } from './charts'
import { Money, Panel, cx } from './ui'

const pct = (n: number) => `${(n * 100).toFixed(1).replace('.', ',')}%`

/** O ano mês a mês: gráfico e tabela com receitas, despesas, resultado, poupança e patrimônio. Clicar num mês abre a lista dele. */
export function YearView({ summary, selectedMonth, onPick }: { summary: YearSummary; selectedMonth: string; onPick: (month: string) => void }) {
  const savings = summary.incomeCents > 0 ? summary.balanceCents / summary.incomeCents : null
  return (
    <div className="flex flex-col gap-5">
      <Panel title={`Receitas × despesas — ${summary.year}`}>
        <div className="mx-auto max-w-3xl">
          <MonthlyBars points={summary.months} />
        </div>
        <div className="mt-2 flex justify-center gap-5 text-xs text-ink-muted">
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-positive" /> Receitas
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-negative" /> Despesas
          </span>
        </div>
      </Panel>

      <Panel flush>
        <table className="w-full border-collapse text-sm">
          <thead className="text-left text-xs font-medium text-ink-muted shadow-[0_1px_0_var(--color-border)]">
            <tr>
              <th className="px-5 py-2.5 font-medium">Mês</th>
              <th className="py-2.5 text-right font-medium">Receitas</th>
              <th className="py-2.5 text-right font-medium">Despesas</th>
              <th className="py-2.5 text-right font-medium">Resultado</th>
              <th className="py-2.5 text-right font-medium">Poupança</th>
              <th className="px-5 py-2.5 text-right font-medium">Patrimônio no fim do mês</th>
            </tr>
          </thead>
          <tbody>
            {summary.months.map((m) => {
              const rate = m.incomeCents > 0 ? m.balanceCents / m.incomeCents : null
              const empty = m.count === 0
              return (
                <tr
                  key={m.month}
                  tabIndex={0}
                  role="button"
                  aria-label={`Abrir ${monthName(m.month)} de ${summary.year}`}
                  onClick={() => onPick(m.month)}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onPick(m.month))}
                  className={cx(
                    'cursor-pointer border-t border-border/60 transition-colors hover:bg-surface-sunken/60 focus-visible:outline-none',
                    m.month === selectedMonth && 'bg-accent/10 shadow-[inset_3px_0_0_var(--color-accent)]',
                    empty && 'text-ink-muted',
                  )}
                >
                  <td className="px-5 py-2.5 font-medium">{monthName(m.month)}</td>
                  <td className="py-2.5 text-right">{m.incomeCents > 0 ? <Money cents={m.incomeCents} tone="income" /> : '—'}</td>
                  <td className="py-2.5 text-right">{m.expenseCents > 0 ? <Money cents={m.expenseCents} tone="expense" /> : '—'}</td>
                  <td className="py-2.5 text-right font-semibold">{empty ? '—' : <Money cents={m.balanceCents} tone="auto" />}</td>
                  <td className="tabular py-2.5 text-right text-ink-muted">{rate === null ? '—' : pct(rate)}</td>
                  <td className="px-5 py-2.5 text-right">{m.netWorthCents === null ? '—' : <Money cents={m.netWorthCents} />}</td>
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-border bg-surface-sunken/60 font-semibold">
              <td className="px-5 py-3">Total de {summary.year}</td>
              <td className="py-3 text-right">
                <Money cents={summary.incomeCents} tone="income" />
              </td>
              <td className="py-3 text-right">
                <Money cents={summary.expenseCents} tone="expense" />
              </td>
              <td className="py-3 text-right">
                <Money cents={summary.balanceCents} tone="auto" />
              </td>
              <td className="tabular py-3 text-right text-ink-muted">{savings === null ? '—' : pct(savings)}</td>
              <td className="px-5 py-3" />
            </tr>
          </tfoot>
        </table>
      </Panel>
    </div>
  )
}
