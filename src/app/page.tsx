'use client'

import { CreditCard, Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { CalendarView } from '@/components/calendar-view'
import { TransactionTable } from '@/components/day-list'
import { useApp } from '@/components/data-provider'
import { Banner, Empty, Kbd, Money, MonthNav, Panel, Segmented, StatCard, inputClass } from '@/components/ui'
import { cardSummary } from '@/domain/card'
import { accountOverview, calendarMonth, categoryBreakdown, groupByDay, monthSummary } from '@/domain/reports'
import { colorForIndex } from '@/components/charts'
import { dayMonth } from '@/lib/format'

/** Lançamentos: resumo do mês, tabela por dia e, ao lado, categorias e faturas. A busca olha todos os meses. */
export default function TransactionsPage() {
  const { data, month, setMonth, accountById, categoryById, archivedIds, setDialog } = useApp()
  const [query, setQuery] = useState('')
  const [view, setView] = useState<'list' | 'calendar'>('list')
  const [selectedDay, setSelectedDay] = useState<string | null>(null)

  const txs = data?.transactions ?? []
  const summary = useMemo(() => monthSummary(txs, month), [txs, month])
  const top = useMemo(() => (data ? categoryBreakdown(txs, data.categories, month, 'expense') : null), [data, txs, month])
  const netWorth = useMemo(
    () => (data ? accountOverview(data.accounts, archivedIds, txs, data.today).netWorthCents : 0),
    [data, archivedIds, txs],
  )

  const days = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return groupByDay(txs, month)
    // Busca global: descrição, categoria, conta e tags.
    const hits = txs.filter((t) =>
      [
        t.description,
        t.tags.join(' '),
        accountById.get(t.accountId)?.name,
        t.toAccountId ? accountById.get(t.toAccountId)?.name : '',
        t.categoryId ? categoryById.get(t.categoryId)?.name : '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(q),
    )
    return groupByDay(hits).slice(0, 80)
  }, [txs, month, query, accountById, categoryById])

  const weeks = useMemo(() => calendarMonth(txs, month), [txs, month])
  const dayItems = useMemo(() => (selectedDay ? groupByDay(txs, month).filter((d) => d.date === selectedDay) : []), [txs, month, selectedDay])

  const cards = useMemo(() => {
    if (!data) return []
    const used = new Set(data.transactions.map((t) => t.accountId))
    return data.accounts
      .filter((a) => a.kind === 'credit_card' && a.closingDay !== null && a.dueDay !== null && !archivedIds.has(a.id) && used.has(a.id))
      .map((card) => ({ card, summary: cardSummary(card, data.transactions, data.today) }))
  }, [data, archivedIds])

  if (!data || !top) return null
  const searching = query.trim() !== ''

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {searching ? (
          <h1 className="text-lg font-semibold">Resultados da busca</h1>
        ) : (
          <div className="flex items-center gap-3">
            <MonthNav month={month} current={data.today.slice(0, 7)} onChange={(m) => (setSelectedDay(null), setMonth(m))} />
            <Segmented
              className="w-52"
              value={view}
              onChange={setView}
              options={[
                { value: 'list', label: 'Lista' },
                { value: 'calendar', label: 'Calendário' },
              ]}
            />
          </div>
        )}
        <div className="relative w-80">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
          <input
            data-search
            className={`${inputClass} pl-9 pr-16`}
            placeholder="Buscar em todos os meses"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && (setQuery(''), e.currentTarget.blur())}
            aria-label="Buscar lançamentos"
          />
          {searching ? (
            <button aria-label="Limpar busca" className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-ink-muted hover:text-ink" onClick={() => setQuery('')}>
              <X size={15} />
            </button>
          ) : (
            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2">
              <Kbd>/</Kbd>
            </span>
          )}
        </div>
      </div>

      {data.issues.length > 0 ? (
        <Banner>
          {data.issues.length} linha(s) da planilha não puderam ser lidas e ficaram de fora. Veja em <strong>Mais</strong>.
        </Banner>
      ) : null}

      {searching ? null : (
        <div className="grid grid-cols-4 gap-4">
          <StatCard label="Receitas do mês">
            <Money cents={summary.incomeCents} tone="income" />
          </StatCard>
          <StatCard label="Despesas do mês">
            <Money cents={summary.expenseCents} tone="expense" />
          </StatCard>
          <StatCard label="Resultado do mês">
            <Money cents={summary.balanceCents} tone="auto" />
          </StatCard>
          <StatCard label="Patrimônio hoje">
            <Money cents={netWorth} />
          </StatCard>
        </div>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)_320px] items-start gap-5">
        {view === 'calendar' && !searching ? (
          <div className="flex flex-col gap-5">
            <Panel flush>
              <CalendarView weeks={weeks} selected={selectedDay} today={data.today} onSelect={setSelectedDay} />
            </Panel>
            <Panel flush>
              {dayItems.length === 0 ? (
                <Empty>{selectedDay ? 'Nenhum lançamento neste dia.' : 'Selecione um dia para ver os lançamentos.'}</Empty>
              ) : (
                <TransactionTable days={dayItems} />
              )}
            </Panel>
          </div>
        ) : (
          <Panel flush>
            {days.length === 0 ? (
              <Empty>{searching ? 'Nada encontrado.' : 'Nenhum lançamento neste mês. Use o botão “Novo lançamento”.'}</Empty>
            ) : (
              <TransactionTable days={days} showYear={searching} />
            )}
          </Panel>
        )}

        <div className="flex flex-col gap-5">
          <Panel title="Maiores despesas do mês">
            {top.totalCents === 0 ? (
              <p className="text-sm text-ink-muted">Sem despesas neste mês.</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {top.slices.slice(0, 6).map((s, i) => (
                  <li key={s.id ?? 'none'}>
                    <div className="flex justify-between gap-3 text-sm">
                      <span className="truncate">{s.name}</span>
                      <Money cents={s.cents} className="font-medium" />
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-sunken">
                      <div className="h-full rounded-full" style={{ width: `${Math.max(s.share * 100, 2)}%`, background: colorForIndex(i) }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {cards.length > 0 ? (
            <Panel title="Faturas dos cartões">
              <ul className="-my-2 divide-y divide-border">
                {cards.map(({ card, summary: s }) => (
                  <li key={card.id} className="py-3">
                    <p className="truncate text-sm font-medium">{card.name.trim()}</p>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <p className="text-xs text-ink-muted">
                        {s.closedUnpaidCents > 0 ? (
                          <>
                            <Money cents={s.closedUnpaidCents} tone="expense" className="font-semibold" /> · vence {dayMonth(s.dueOn)}
                          </>
                        ) : (
                          'Fatura fechada em dia'
                        )}
                      </p>
                      {s.closedUnpaidCents > 0 ? (
                        <button
                          onClick={() => setDialog({ type: 'pay', cardId: card.id })}
                          className="flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-xs font-semibold text-accent-ink hover:opacity-90"
                        >
                          <CreditCard size={12} /> Pagar
                        </button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
        </div>
      </div>
    </div>
  )
}
