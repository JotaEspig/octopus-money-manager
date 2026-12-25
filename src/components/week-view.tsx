'use client'

import type { WeekSummary } from '@/domain/reports'
import { dayMonth } from '@/lib/format'
import { Money, cx } from './ui'

/** Semanas do mês: as bordas são cortadas, então as linhas somam exatamente o mês. Clicar numa semana a seleciona. */
export function WeekView({ weeks, selected, onSelect }: { weeks: WeekSummary[]; selected: string | null; onSelect: (start: string | null) => void }) {
  return (
    <table className="w-full table-fixed border-collapse text-sm">
      <colgroup>
        <col />
        <col className="w-[18%]" />
        <col className="w-[18%]" />
        <col className="w-[18%]" />
        <col className="w-[10%]" />
      </colgroup>
      <thead className="text-left text-xs font-medium text-ink-muted shadow-[0_1px_0_var(--color-border)]">
        <tr>
          <th className="px-5 py-2.5 font-medium">Semana</th>
          <th className="py-2.5 text-right font-medium">Receitas</th>
          <th className="py-2.5 text-right font-medium">Despesas</th>
          <th className="py-2.5 text-right font-medium">Resultado</th>
          <th className="px-5 py-2.5 text-right font-medium">Lanç.</th>
        </tr>
      </thead>
      <tbody>
        {weeks.map((w, i) => {
          const isSelected = w.start === selected
          return (
            <tr
              key={w.start}
              tabIndex={0}
              role="button"
              aria-pressed={isSelected}
              aria-label={`Semana ${i + 1}: ${dayMonth(w.start)} a ${dayMonth(w.end)}`}
              onClick={() => onSelect(isSelected ? null : w.start)}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onSelect(isSelected ? null : w.start))}
              className={cx(
                'cursor-pointer border-t border-border/60 transition-colors hover:bg-surface-sunken/60 focus-visible:outline-none',
                isSelected && 'bg-accent/10 shadow-[inset_3px_0_0_var(--color-accent)]',
              )}
            >
              <td className="px-5 py-3">
                <span className="font-medium">
                  {dayMonth(w.start)} – {dayMonth(w.end)}
                </span>
                <span className="ml-2 text-xs text-ink-muted">semana {i + 1}</span>
              </td>
              <td className="py-3 text-right">{w.incomeCents > 0 ? <Money cents={w.incomeCents} tone="income" /> : <span className="text-ink-muted">—</span>}</td>
              <td className="py-3 text-right">{w.expenseCents > 0 ? <Money cents={w.expenseCents} tone="expense" /> : <span className="text-ink-muted">—</span>}</td>
              <td className="py-3 text-right font-semibold">
                <Money cents={w.balanceCents} tone="auto" />
              </td>
              <td className="tabular px-5 py-3 text-right text-ink-muted">{w.count}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
