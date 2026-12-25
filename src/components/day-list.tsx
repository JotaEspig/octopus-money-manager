'use client'

import { ArrowRight, EyeOff, Repeat } from 'lucide-react'
import type { DayGroup } from '@/domain/reports'
import type { Transaction } from '@/domain/types'
import { dayTitle } from '@/lib/format'
import { useApp } from './data-provider'
import { Money, cx } from './ui'

/**
 * Lançamentos em tabela, agrupados por dia: cada dia ganha uma faixa com o total
 * e, embaixo, uma linha por lançamento. Clicar na linha abre a edição.
 */
export function TransactionTable({ days, showYear = false }: { days: DayGroup[]; showYear?: boolean }) {
  return (
    <table className="w-full table-fixed border-collapse text-sm">
      <colgroup>
        <col className="w-[24%]" />
        <col />
        <col className="w-[30%]" />
        <col className="w-[72px]" />
        <col className="w-[124px]" />
      </colgroup>
      <thead className="sticky top-0 z-10 bg-surface-raised text-left text-xs font-medium text-ink-muted shadow-[0_1px_0_var(--color-border)]">
        <tr>
          <th className="px-5 py-2.5 font-medium">Categoria</th>
          <th className="py-2.5 font-medium">Descrição</th>
          <th className="py-2.5 font-medium">Conta</th>
          <th className="py-2.5 text-center font-medium" />
          <th className="px-5 py-2.5 text-right font-medium">Valor</th>
        </tr>
      </thead>
      {days.map((day) => (
        <tbody key={day.date} className="border-t border-border">
          <tr className="bg-surface-sunken/70">
            {/* Uma célula só: título à esquerda, totais do dia à direita — sem depender da largura da coluna de valor. */}
            <th colSpan={5} className="px-5 py-1.5 text-xs font-semibold">
              <div className="flex items-center justify-between">
                <span className="capitalize text-ink-muted">
                  {dayTitle(day.date)}
                  {showYear ? ` · ${day.date.slice(0, 4)}` : ''}
                </span>
                <span className="flex gap-4">
                  {day.incomeCents > 0 ? <Money cents={day.incomeCents} tone="income" /> : null}
                  {day.expenseCents > 0 ? <Money cents={day.expenseCents} tone="expense" /> : null}
                </span>
              </div>
            </th>
          </tr>
          {day.items.map((t) => (
            <Row key={t.id} t={t} />
          ))}
        </tbody>
      ))}
    </table>
  )
}

function Row({ t }: { t: Transaction }) {
  const { accountById, categoryById, setDialog } = useApp()
  const account = accountById.get(t.accountId)?.name.trim() ?? '?'
  const to = t.toAccountId ? (accountById.get(t.toAccountId)?.name.trim() ?? '?') : null
  const category = t.categoryId ? categoryById.get(t.categoryId) : undefined
  const parent = category?.parentId ? categoryById.get(category.parentId) : undefined

  const title =
    t.kind === 'transfer' ? 'Transferência' : t.kind === 'adjustment' ? 'Ajuste de saldo' : category ? (parent ? `${parent.name} › ${category.name}` : category.name) : 'Sem categoria'
  const tone = t.kind === 'income' ? 'income' : t.kind === 'expense' ? 'expense' : 'neutral'

  return (
    <tr
      tabIndex={0}
      role="button"
      aria-label={`Editar: ${title}`}
      className="cursor-pointer border-t border-border/60 transition-colors hover:bg-surface-sunken/60 focus-visible:bg-surface-sunken/60 focus-visible:outline-none"
      onClick={() => setDialog({ type: 'edit', transaction: t })}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setDialog({ type: 'edit', transaction: t }))}
    >
      <td className={cx('truncate px-5 py-2.5 font-medium', (t.kind === 'transfer' || t.kind === 'adjustment' || !category) && 'text-ink-muted', t.excludeFromReports && 'opacity-60')}>{title}</td>
      <td className="truncate py-2.5 pr-3 text-ink-muted">{t.description}</td>
      <td className="py-2.5 pr-3 text-ink-muted">
        {t.kind === 'transfer' ? (
          <span className="flex items-center gap-1">
            {/* A origem não encolhe até 55% (nome curto aparece inteiro); o destino ocupa o que sobrar. */}
            <span className="max-w-[55%] shrink-0 truncate">{account}</span>
            <ArrowRight size={12} className="shrink-0" />
            <span className="min-w-0 truncate">{to}</span>
          </span>
        ) : (
          <span className="block truncate">{account}</span>
        )}
      </td>
      <td className="py-2.5">
        <span className="flex items-center justify-center gap-1.5 text-ink-muted">
          {t.installment ? (
            <span className="rounded-md bg-surface-sunken px-1.5 py-0.5 text-[10px] font-semibold tabular">
              {t.installment.number}/{t.installment.total}
            </span>
          ) : null}
          {t.recurrenceId ? <Repeat size={13} aria-label="Recorrente" /> : null}
          {t.excludeFromReports ? <EyeOff size={13} aria-label="Fora dos relatórios" /> : null}
        </span>
      </td>
      <td className="px-5 py-2.5 text-right font-semibold">
        <Money cents={t.amountCents} tone={t.kind === 'adjustment' ? 'auto' : tone} />
      </td>
    </tr>
  )
}
