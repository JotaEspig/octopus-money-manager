'use client'

import type { CalendarDay } from '@/domain/reports'
import { formatBRL } from '@/lib/money'
import { cx } from './ui'

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

/** Valor curto para caber na célula: 1.234,56 → 1,2 mil; abaixo de 1000 mostra inteiro. */
function compact(cents: number): string {
  const reais = cents / 100
  if (reais >= 10_000) return `${Math.round(reais / 1000)} mil`
  if (reais >= 1000) return `${(reais / 1000).toFixed(1).replace('.', ',')} mil`
  return formatBRL(cents).replace('R$ ', '')
}

/** Calendário do mês: receita e despesa de cada dia; clicar seleciona o dia. */
export function CalendarView({
  weeks,
  selected,
  today,
  onSelect,
}: {
  weeks: CalendarDay[][]
  selected: string | null
  today: string
  onSelect: (date: string | null) => void
}) {
  return (
    <div role="grid" aria-label="Calendário do mês">
      <div className="grid grid-cols-7 border-b border-border text-center text-xs font-medium text-ink-muted" role="row">
        {WEEKDAYS.map((d) => (
          <div key={d} className="py-2" role="columnheader">
            {d}
          </div>
        ))}
      </div>
      {weeks.map((week, w) => (
        <div key={w} className="grid grid-cols-7" role="row">
          {week.map((day) => {
            const isSelected = day.date === selected
            const isToday = day.date === today
            return (
              <button
                key={day.date}
                role="gridcell"
                disabled={!day.inMonth}
                aria-selected={isSelected}
                aria-label={`${day.date}${day.count ? `, ${day.count} lançamento(s)` : ''}`}
                onClick={() => onSelect(isSelected ? null : day.date)}
                className={cx(
                  'flex min-h-24 flex-col items-stretch gap-0.5 border-b border-r border-border/60 p-1.5 text-left transition-colors',
                  day.inMonth ? 'hover:bg-surface-sunken/60' : 'bg-surface-sunken/30 opacity-40',
                  isSelected && 'bg-accent/10 ring-2 ring-inset ring-accent',
                )}
              >
                <span
                  className={cx(
                    'flex size-6 items-center justify-center self-start rounded-full text-xs font-semibold',
                    isToday ? 'bg-accent text-accent-ink' : 'text-ink-muted',
                  )}
                >
                  {Number(day.date.slice(8))}
                </span>
                {day.incomeCents > 0 ? <span className="tabular truncate text-[11px] font-medium text-positive">{compact(day.incomeCents)}</span> : null}
                {day.expenseCents > 0 ? <span className="tabular truncate text-[11px] font-medium text-negative">{compact(day.expenseCents)}</span> : null}
                {day.count > 0 && day.incomeCents === 0 && day.expenseCents === 0 ? <span className="text-[10px] text-ink-muted">{day.count} lanç.</span> : null}
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}
