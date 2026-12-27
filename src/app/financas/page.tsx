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
import { accountBalances } from '@/domain/balances'
import { accountOverview, accountStatement, calendarMonth, categoryBreakdown, groupByDay, monthSummary, weeklySummary, yearSummary } from '@/domain/reports'
import { dayMonth } from '@/lib/format'

type View = 'list' | 'calendar' | 'week' | 'year'

/**
 * Lançamentos em quatro visões: Lista (por dia), Calendário, Semanal e Anual.
 * A busca olha todos os meses; o painel da direita traz categorias e faturas.
 *
 * Com uma CONTA escolhida, tudo se restringe a ela e a lista vira extrato:
 * valor com o sinal do efeito na conta, saldo no fim de cada dia e, no topo,
 * saldo inicial, entradas, saídas e saldo final — para conferir com o banco.
 */
export default function TransactionsPage() {
  const { data, month, setMonth, accountById, categoryById, archivedIds, setDialog, accountFilter, setAccountFilter } = useApp()
  const [query, setQuery] = useState('')
  const [view, setView] = useState<View>('list')
  const [selectedDay, setSelectedDay] = useState<string | null>(null)
  const [selectedWeek, setSelectedWeek] = useState<string | null>(null)
  const dues = useCardDues()

  const all = data?.transactions ?? []
  const txs = useMemo(
    () => (accountFilter ? all.filter((t) => t.accountId === accountFilter || t.toAccountId === accountFilter) : all),
    [all, accountFilter],
  )
  const statement = useMemo(() => (accountFilter ? accountStatement(accountFilter, all, month) : null), [accountFilter, all, month])
  const perspective = useMemo(
    () => (statement ? { accountId: statement.accountId, closingByDay: new Map(statement.days.map((d) => [d.date, d.closingCents])) } : undefined),
    [statement],
  )
  const accountToday = useMemo(
    () => (data && accountFilter ? (accountBalances(data.accounts, all, data.today).get(accountFilter) ?? 0) : 0),
    [data, all, accountFilter],
  )
  const year = Number(month.slice(0, 4))
  const summary = useMemo(() => monthSummary(txs, month), [txs, month])
  const yearly = useMemo(() => yearSummary(txs, year), [txs, year])
  const top = useMemo(() => (data ? categoryBreakdown(txs, data.categories, month, 'expense') : null), [data, txs, month])
  const netWorth = useMemo(
    () => (data ? accountOverview(data.accounts, archivedIds, all, data.today, data.fx).netWorthCents : 0),
    [data, archivedIds, all],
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
  const focused = accountFilter ? accountById.get(accountFilter) : undefined
  const sortedAccounts = [...data.accounts].sort((a, b) => a.order - b.order)
  const accountSelect = (
    <select
      className={cx(inputClass.replace('w-full', 'w-52'), focused && 'border-accent font-medium')}
      value={accountFilter ?? ''}
      onChange={(e) => setAccountFilter(e.target.value || null)}
      aria-label="Filtrar por conta"
    >
      <option value="">Todas as contas</option>
      {sortedAccounts.filter((a) => !archivedIds.has(a.id)).map((a) => (
        <option key={a.id} value={a.id}>
          {a.name.trim()}
        </option>
      ))}
      {sortedAccounts.some((a) => archivedIds.has(a.id)) ? (
        <optgroup label="Arquivadas">
          {sortedAccounts.filter((a) => archivedIds.has(a.id)).map((a) => (
            <option key={a.id} value={a.id}>
              {a.name.trim()}
            </option>
          ))}
        </optgroup>
      ) : null}
    </select>
  )
  // Mês com dia depois de hoje: o saldo final já inclui o que está agendado.
  const monthHasFuture = month >= data.today.slice(0, 7) && (statement?.days.some((d) => d.date > data.today) ?? false)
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
              className="w-[22rem]"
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
        <div className="flex shrink-0 items-center gap-3">
        {accountSelect}
        <div className="relative w-64">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
          <input
            data-search
            className={`${inputClass} pl-9 pr-16`}
            placeholder="Buscar em tudo"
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
      </div>

      {data.issues.length > 0 ? (
        <Banner>
          {data.issues.length} registro(s) não puderam ser lidos e ficaram de fora. Veja em <strong>Mais</strong>.
        </Banner>
      ) : null}

      {searching ? null : statement && focused && !isYear ? (
        <div className="grid grid-cols-4 gap-4">
          <StatCard label="Saldo inicial" hint="no fim do mês anterior">
            <Money cents={statement.openingCents} tone="auto" currency={focused?.currency} />
          </StatCard>
          <StatCard label="Entradas no mês">
            <Money cents={statement.inCents} tone="income" currency={focused?.currency} />
          </StatCard>
          <StatCard label="Saídas no mês">
            <Money cents={statement.outCents} tone="expense" currency={focused?.currency} />
          </StatCard>
          <StatCard label="Saldo final" {...(monthHasFuture ? { hint: 'inclui lançamentos com data futura' } : {})}>
            <Money cents={statement.closingCents} tone="auto" currency={focused?.currency} />
          </StatCard>
        </div>
      ) : searching ? null : (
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
          {focused ? (
            <StatCard label={`Saldo hoje · ${focused.name.trim()}`}>
              <Money cents={accountToday} tone="auto" currency={focused?.currency} />
            </StatCard>
          ) : (
            <StatCard label="Patrimônio hoje">
              <Money cents={netWorth} />
            </StatCard>
          )}
        </div>
      )}

      <div className={cx('grid items-start gap-5', isYear ? 'grid-cols-1' : 'grid-cols-[minmax(0,1fr)_320px]')}>
        {searching ? (
          <Panel flush>{searchResults.length === 0 ? <Empty>Nada encontrado.</Empty> : <TransactionTable days={searchResults} showYear {...(accountFilter ? { perspective: { accountId: accountFilter } } : {})} />}</Panel>
        ) : view === 'year' ? (
          <YearView summary={yearly} selectedMonth={month} onPick={(m) => (setMonth(m), changeView('list'))} />
        ) : view === 'calendar' ? (
          <div className="flex flex-col gap-5">
            <Panel flush>
              <CalendarView weeks={calendar} selected={selectedDay} today={data.today} onSelect={setSelectedDay} />
            </Panel>
            <Panel flush>
              {dayItems.length === 0 ? <Empty>{selectedDay ? 'Nenhum lançamento neste dia.' : 'Selecione um dia para ver os lançamentos.'}</Empty> : <TransactionTable days={dayItems} {...(perspective ? { perspective } : {})} />}
            </Panel>
          </div>
        ) : view === 'week' ? (
          <div className="flex flex-col gap-5">
            <Panel flush>
              <WeekView weeks={weeks} selected={selectedWeek} onSelect={setSelectedWeek} />
            </Panel>
            <Panel flush>
              {weekItems.length === 0 ? <Empty>{selectedWeek ? 'Nenhum lançamento nesta semana.' : 'Selecione uma semana para ver os lançamentos.'}</Empty> : <TransactionTable days={weekItems} {...(perspective ? { perspective } : {})} />}
            </Panel>
          </div>
        ) : (
          <Panel flush>
            {monthDays.length === 0 ? (
              <Empty>{focused ? `Nenhum lançamento em ${focused.name.trim()} neste mês.` : 'Nenhum lançamento neste mês. Use o botão “Novo lançamento”.'}</Empty>
            ) : (
              <TransactionTable days={monthDays} {...(perspective ? { perspective } : {})} />
            )}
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
