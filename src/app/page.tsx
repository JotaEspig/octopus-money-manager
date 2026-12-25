'use client'

import { CreditCard, Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { CalendarView } from '@/components/calendar-view'
import { colorForIndex } from '@/components/charts'
import { TransactionTable } from '@/components/day-list'
import { useApp } from '@/components/data-provider'
import { dueLabel, dueTone, useCardDues } from '@/components/due'
import { Banner, Empty, Kbd, Money, MonthNav, Panel, Segmented, StatCard, YearNav, cx, inputClass } from '@/components/ui'
import { WeekView } from '@/components/week-view'
import { YearView } from '@/components/year-view'
import { accountOverview, calendarMonth, categoryBreakdown, groupByDay, monthSummary, weeklySummary, yearSummary } from '@/domain/reports'
import { dayMonth } from '@/lib/format'

type View = 'list' | 'calendar' | 'week' | 'year'

/**
 * Lançamentos em quatro visões: Lista (por dia), Calendário, Semanal e Anual.
 * A busca olha todos os meses; o painel da direita traz categorias e faturas.
 */
export default function TransactionsPage() {
  const { data, month, setMonth, accountById, categoryById, archivedIds, setDialog } = useApp()
  const [query, setQuery] = useState('')
  const [view, setView] = useState<View>('list')
  const [selectedDay, setSelectedDay] = useState<string | null>(null)
  const [selectedWeek, setSelectedWeek] = useState<string | null>(null)
  const dues = useCardDues()

  const txs = data?.transactions ?? []
  const year = Number(month.slice(0, 4))
  const summary = useMemo(() => monthSummary(txs, month), [txs, month])
  const yearly = useMemo(() => yearSummary(txs, year), [txs, year])
  const top = useMemo(() => (data ? categoryBreakdown(txs, data.categories, month, 'expense') : null), [data, txs, month])
  const netWorth = useMemo(
    () => (data ? accountOverview(data.accounts, archivedIds, txs, data.today).netWorthCents : 0),
    [data, archivedIds, txs],
  )
  const weeks = useMemo(() => weeklySummary(txs, month), [txs, month])
  const calendar = useMemo(() => calendarMonth(txs, month), [txs, month])
  const monthDays = useMemo(() => groupByDay(txs, month), [txs, month])
  const dayItems = useMemo(() => (selectedDay ? monthDays.filter((d) => d.date === selectedDay) : []), [monthDays, selectedDay])
  const weekItems = useMemo(() => {
    const w = weeks.find((x) => x.start === selectedWeek)
    return w ? monthDays.filter((d) => d.date >= w.start && d.date <= w.end) : []
  }, [weeks, monthDays, selectedWeek])

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return null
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
  }, [txs, query, accountById, categoryById])

  if (!data || !top) return null
  const searching = searchResults !== null
  const currentMonth = data.today.slice(0, 7)
  const currentYear = Number(data.today.slice(0, 4))
  const isYear = view === 'year' && !searching

  const changeView = (v: View) => {
    setView(v)
    setSelectedDay(null)
    setSelectedWeek(null)
  }
  const changeMonth = (m: string) => {
    setSelectedDay(null)
    setSelectedWeek(null)
    setMonth(m)
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {searching ? (
          <h1 className="text-lg font-semibold">Resultados da busca</h1>
        ) : (
          <div className="flex items-center gap-3">
            {isYear ? (
              <YearNav year={year} currentYear={currentYear} onChange={(y) => changeMonth(`${y}-${month.slice(5)}`)} />
            ) : (
              <MonthNav month={month} current={currentMonth} onChange={changeMonth} />
            )}
            <Segmented<View>
              className="w-[26rem]"
              value={view}
              onChange={changeView}
              options={[
                { value: 'list', label: 'Lista' },
                { value: 'calendar', label: 'Calendário' },
                { value: 'week', label: 'Semanal' },
                { value: 'year', label: 'Anual' },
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
          <StatCard label={isYear ? `Receitas de ${year}` : 'Receitas do mês'}>
            <Money cents={isYear ? yearly.incomeCents : summary.incomeCents} tone="income" />
          </StatCard>
          <StatCard label={isYear ? `Despesas de ${year}` : 'Despesas do mês'}>
            <Money cents={isYear ? yearly.expenseCents : summary.expenseCents} tone="expense" />
          </StatCard>
          <StatCard label={isYear ? `Resultado de ${year}` : 'Resultado do mês'}>
            <Money cents={isYear ? yearly.balanceCents : summary.balanceCents} tone="auto" />
          </StatCard>
          <StatCard label="Patrimônio hoje">
            <Money cents={netWorth} />
          </StatCard>
        </div>
      )}

      <div className={cx('grid items-start gap-5', isYear ? 'grid-cols-1' : 'grid-cols-[minmax(0,1fr)_320px]')}>
        {searching ? (
          <Panel flush>{searchResults.length === 0 ? <Empty>Nada encontrado.</Empty> : <TransactionTable days={searchResults} showYear />}</Panel>
        ) : view === 'year' ? (
          <YearView summary={yearly} selectedMonth={month} onPick={(m) => (setMonth(m), changeView('list'))} />
        ) : view === 'calendar' ? (
          <div className="flex flex-col gap-5">
            <Panel flush>
              <CalendarView weeks={calendar} selected={selectedDay} today={data.today} onSelect={setSelectedDay} />
            </Panel>
            <Panel flush>
              {dayItems.length === 0 ? <Empty>{selectedDay ? 'Nenhum lançamento neste dia.' : 'Selecione um dia para ver os lançamentos.'}</Empty> : <TransactionTable days={dayItems} />}
            </Panel>
          </div>
        ) : view === 'week' ? (
          <div className="flex flex-col gap-5">
            <Panel flush>
              <WeekView weeks={weeks} selected={selectedWeek} onSelect={setSelectedWeek} />
            </Panel>
            <Panel flush>
              {weekItems.length === 0 ? <Empty>{selectedWeek ? 'Nenhum lançamento nesta semana.' : 'Selecione uma semana para ver os lançamentos.'}</Empty> : <TransactionTable days={weekItems} />}
            </Panel>
          </div>
        ) : (
          <Panel flush>
            {monthDays.length === 0 ? <Empty>Nenhum lançamento neste mês. Use o botão “Novo lançamento”.</Empty> : <TransactionTable days={monthDays} />}
          </Panel>
        )}

        {isYear ? null : (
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

            {dues.length > 0 ? (
              <Panel title="Faturas dos cartões">
                <ul className="-m-2 flex flex-col gap-1">
                  {dues.map(({ card, summary: s, due }) => (
                    <li key={card.id} className={cx('rounded-xl border p-2', dueTone(due.state))}>
                      <p className="truncate text-sm font-medium">{card.name.trim()}</p>
                      <div className="mt-1 flex items-center justify-between gap-2">
                        <p className="text-xs text-ink-muted">
                          {s.closedUnpaidCents > 0 ? (
                            <>
                              <Money cents={s.closedUnpaidCents} tone="expense" className="font-semibold" /> ·{' '}
                              <span className={cx(due.state === 'overdue' || due.state === 'today' ? 'font-semibold text-negative' : due.state === 'soon' ? 'font-semibold text-warning' : '')}>
                                {due.state === 'upcoming' ? `vence ${dayMonth(due.dueOn)}` : dueLabel(due).toLowerCase()}
                              </span>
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
        )}
      </div>
    </div>
  )
}
