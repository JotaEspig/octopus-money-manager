'use client'

import { CreditCard, TriangleAlert } from 'lucide-react'
import { dateBR } from '@/lib/format'
import { useApp } from './data-provider'
import { dueLabel, dueTone, needsAttention, useCardDues } from './due'
import { Money, cx } from './ui'

/** Faixa no topo do app: faturas vencidas, que vencem hoje ou nos próximos dias. Só no app, nunca na planilha. */
export function DueAlerts() {
  const { setDialog } = useApp()
  const alerts = useCardDues()
    .filter(needsAttention)
    .sort((a, b) => a.due.days - b.due.days)
  if (alerts.length === 0) return null

  return (
    <section aria-label="Faturas que pedem atenção" className="mb-5 flex flex-col gap-2">
      {alerts.map(({ card, summary, due }) => (
        <div key={card.id} role="alert" className={cx('flex items-center gap-3 rounded-xl border px-4 py-2.5 text-sm', dueTone(due.state))}>
          <TriangleAlert size={16} className={cx('shrink-0', due.state === 'soon' ? 'text-warning' : 'text-negative')} />
          <p className="min-w-0 flex-1">
            <strong className={due.state === 'soon' ? 'text-warning' : 'text-negative'}>{dueLabel(due)}</strong>
            <span className="text-ink-muted">
              {' '}
              · {card.name.trim()} · vencimento {dateBR(due.dueOn)} ·{' '}
            </span>
            <Money cents={summary.closedUnpaidCents} tone="expense" className="font-semibold" />
          </p>
          <button
            onClick={() => setDialog({ type: 'pay', cardId: card.id })}
            className="flex shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink hover:opacity-90"
          >
            <CreditCard size={13} /> Pagar
          </button>
        </div>
      ))}
    </section>
  )
}
