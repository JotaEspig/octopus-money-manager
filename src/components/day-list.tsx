'use client'

import { ArrowLeft, ArrowRight, EyeOff, Repeat } from 'lucide-react'
import { effectOn } from '@/domain/balances'
import type { DayGroup } from '@/domain/reports'
import type { Transaction } from '@/domain/types'
import { dayTitle } from '@/lib/format'
import { useApp } from './data-provider'
import { Money, cx } from './ui'

/**
 * Visão de extrato de UMA conta: valores com o sinal do efeito nela e, na faixa
 * de cada dia, o saldo no fim do dia (o que o extrato do banco mostra).
 */
export interface AccountPerspective {
  accountId: string
  /** Saldo no fim de cada dia, por data. Ausente = não mostra saldo (ex.: busca). */
  closingByDay?: ReadonlyMap<string, number>
}

/**
 * Lançamentos em tabela, agrupados por dia: cada dia ganha uma faixa com o total
 * e, embaixo, uma linha por lançamento. Clicar na linha abre a edição.
 */
export function TransactionTable({ days, showYear = false, perspective }: { days: DayGroup[]; showYear?: boolean; perspective?: AccountPerspective }) {
  const { accountById } = useApp()
  // No extrato, os valores são na moeda da conta filtrada.
  const perspectiveCurrency = perspective ? accountById.get(perspective.accountId)?.currency || 'BRL' : 'BRL'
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
          <th className="py-2.5 font-medium">{perspective ? 'Contrapartida' : 'Conta'}</th>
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
                {perspective?.closingByDay?.has(day.date) ? (
                  <span className="flex items-center gap-1.5">
                    <span className="font-medium text-ink-muted">Saldo do dia</span>
                    <Money cents={perspective.closingByDay.get(day.date) ?? 0} currency={perspectiveCurrency} signed />
                  </span>
                ) : perspective ? (
                  <Money cents={day.items.reduce((s, t) => s + effectOn(t, perspective.accountId), 0)} currency={perspectiveCurrency} tone="auto" signed />
                ) : (
                  <span className="flex gap-4">
                    {day.incomeCents > 0 ? <Money cents={day.incomeCents} tone="income" /> : null}
                    {day.expenseCents > 0 ? <Money cents={day.expenseCents} tone="expense" /> : null}
                  </span>
                )}
              </div>
            </th>
          </tr>
          {day.items.map((t) => (
            <Row key={t.id} t={t} perspective={perspective} />
          ))}
        </tbody>
      ))}
    </table>
  )
}

function Row({ t, perspective }: { t: Transaction; perspective?: AccountPerspective | undefined }) {
  const { accountById, categoryById, setDialog } = useApp()
  const account = accountById.get(t.accountId)?.name.trim() ?? '?'
  const to = t.toAccountId ? (accountById.get(t.toAccountId)?.name.trim() ?? '?') : null
  const category = t.categoryId ? categoryById.get(t.categoryId) : undefined
  const parent = category?.parentId ? categoryById.get(category.parentId) : undefined

  // Lançamento calculado de uma operação do Investimentos: só leitura aqui.
  const fromTrade = Boolean(t.tradeId)
  const fromCurrency = accountById.get(t.accountId)?.currency || 'BRL'
  const toCurrency = t.toAccountId ? accountById.get(t.toAccountId)?.currency || 'BRL' : fromCurrency
  const exchange = t.kind === 'transfer' && fromCurrency !== toCurrency
  const title = fromTrade
    ? 'Investimentos'
    : exchange ? 'Câmbio'
    : t.kind === 'transfer' ? 'Transferência' : t.kind === 'adjustment' ? 'Ajuste de saldo' : category ? (parent ? `${parent.name} › ${category.name}` : category.name) : 'Sem categoria'
  const tone = t.kind === 'income' ? 'income' : t.kind === 'expense' ? 'expense' : 'neutral'

  return (
    <tr
      {...(fromTrade
        ? { title: 'Vem de uma operação do Investimentos — muda-se lá', className: 'border-t border-border/60' }
        : {
            tabIndex: 0,
            role: 'button',
            'aria-label': `Editar: ${title}`,
            className: 'cursor-pointer border-t border-border/60 transition-colors hover:bg-surface-sunken/60 focus-visible:bg-surface-sunken/60 focus-visible:outline-none',
            onClick: () => setDialog({ type: 'edit', transaction: t }),
            onKeyDown: (e: React.KeyboardEvent) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setDialog({ type: 'edit', transaction: t })),
          })}
    >
      <td className={cx('truncate px-5 py-2.5 font-medium', (t.kind === 'transfer' || t.kind === 'adjustment' || !category) && 'text-ink-muted', t.excludeFromReports && 'opacity-60')}>{title}</td>
      <td className="truncate py-2.5 pr-3 text-ink-muted">{t.description}</td>
      <td className="py-2.5 pr-3 text-ink-muted">
        {perspective ? (
          // No extrato a conta é sempre a filtrada: mostra para onde foi ou de onde veio.
          t.kind === 'transfer' ? (
            <span className="flex items-center gap-1">
              {t.accountId === perspective.accountId ? <ArrowRight size={12} className="shrink-0" aria-label="para" /> : <ArrowLeft size={12} className="shrink-0" aria-label="de" />}
              <span className="min-w-0 truncate">{t.accountId === perspective.accountId ? to : account}</span>
            </span>
          ) : null
        ) : t.kind === 'transfer' ? (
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
        {perspective ? (
          <Money cents={effectOn(t, perspective.accountId)} currency={t.toAccountId === perspective.accountId ? toCurrency : fromCurrency} tone="auto" signed />
        ) : exchange ? (
          // Câmbio: o que saiu e o que entrou, cada um na sua moeda.
          <span className="flex flex-col items-end leading-tight">
            <Money cents={t.amountCents} currency={fromCurrency} />
            <span className="text-xs font-normal text-ink-muted">→ <Money cents={t.toAmountCents ?? t.amountCents} currency={toCurrency} className="text-ink-muted" /></span>
          </span>
        ) : (
          <Money cents={t.amountCents} currency={fromCurrency} tone={t.kind === 'adjustment' ? 'auto' : tone} />
        )}
      </td>
    </tr>
  )
}
