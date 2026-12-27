'use client'

import { CreditCard, Pencil, Plus } from 'lucide-react'
import { useMemo } from 'react'
import { useApp } from '@/components/data-provider'
import { dueLabel, dueTone } from '@/components/due'
import { Money, Panel, StatCard, cx } from '@/components/ui'
import { dueInfo } from '@/domain/card'
import { cardSummary } from '@/domain/card'
import { accountOverview, type AccountRow } from '@/domain/reports'
import { dateBR } from '@/lib/format'
import { ACCOUNT_KIND_LABEL } from '@/domain/labels'

/** Contas: saldos, patrimônio e, nos cartões, a fatura com o botão de pagar. */
export default function AccountsPage() {
  const { data, archivedIds, setDialog } = useApp()
  const archived = (data?.accounts ?? []).filter((a) => archivedIds.has(a.id))

  const overview = useMemo(
    () => (data ? accountOverview(data.accounts, archivedIds, data.transactions, data.today, data.fx) : null),
    [data, archivedIds],
  )
  const used = useMemo(() => {
    const ids = new Set<string>()
    for (const t of data?.transactions ?? []) {
      ids.add(t.accountId)
      if (t.toAccountId) ids.add(t.toAccountId)
    }
    return ids
  }, [data?.transactions])

  if (!data || !overview) return null

  const active = overview.rows.filter((r) => used.has(r.account.id) || r.balanceCents !== 0)
  const idle = overview.rows.filter((r) => !used.has(r.account.id) && r.balanceCents === 0)
  const groups = new Map<string, AccountRow[]>()
  for (const r of active) groups.set(r.account.kind, [...(groups.get(r.account.kind) ?? []), r])
  const cards = groups.get('credit_card') ?? []
  groups.delete('credit_card')

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">Contas</h1>
        <button
          onClick={() => setDialog({ type: 'account' })}
          className="flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-sm font-semibold text-accent-ink hover:opacity-90"
        >
          <Plus size={15} /> Nova conta
        </button>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <StatCard label="Ativos">
          <Money cents={overview.assetsCents} tone="income" />
        </StatCard>
        <StatCard label="Dívidas">
          <Money cents={overview.debtsCents} tone="expense" signed />
        </StatCard>
        <StatCard label="Patrimônio líquido">
          <Money cents={overview.netWorthCents} tone="auto" />
        </StatCard>
      </div>

      <div className="grid grid-cols-2 items-start gap-5">
        <div className="flex flex-col gap-5">
          {[...groups.entries()].map(([kind, rows]) => (
            <Panel key={kind} title={ACCOUNT_KIND_LABEL[kind as keyof typeof ACCOUNT_KIND_LABEL]} flush>
              <ul className="divide-y divide-border">
                {rows.map((r) => (
                  <li key={r.account.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                    <span className="min-w-0 truncate font-medium">{r.account.name.trim()}</span>
                    <span className="flex items-center gap-3">
                      {r.account.currency && r.account.currency !== 'BRL' ? (
                        // Conta em moeda estrangeira: o saldo nela e quanto vale em reais hoje.
                        <span className="flex flex-col items-end leading-tight">
                          <Money cents={r.balanceCents} currency={r.account.currency} tone="auto" className="font-semibold" />
                          <span className="text-xs text-ink-muted">
                            ≈ <Money cents={r.balanceBrlCents} className="text-ink-muted" signed />
                          </span>
                        </span>
                      ) : (
                        <Money cents={r.balanceCents} tone="auto" className="font-semibold" />
                      )}
                      <EditButton onClick={() => setDialog({ type: 'account', accountId: r.account.id })} />
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          ))}
        </div>

        <div className="flex flex-col gap-5">
          {cards.length > 0 ? (
            <Panel title="Cartões de crédito" flush>
              <ul className="divide-y divide-border">
                {cards.map((r) => (
                  <li key={r.account.id} className="px-5 py-4">
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate font-medium">{r.account.name.trim()}</span>
                      <span className="flex items-center gap-3">
                        <Money cents={r.balanceCents} tone="auto" className="font-semibold" />
                        <EditButton onClick={() => setDialog({ type: 'account', accountId: r.account.id })} />
                      </span>
                    </div>
                    {r.account.closingDay !== null && r.account.dueDay !== null ? (
                      <CardLine accountId={r.account.id} onPay={() => setDialog({ type: 'pay', cardId: r.account.id })} />
                    ) : null}
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}

          {idle.length > 0 ? (
            <details className="rounded-2xl border border-border bg-surface-raised px-5 py-3 text-sm text-ink-muted">
              <summary className="cursor-pointer">Contas sem movimento ({idle.length})</summary>
              <ul className="mt-2 flex flex-col gap-1">
                {idle.map((r) => (
                  <li key={r.account.id}>
                    {r.account.name.trim()} <span className="text-xs">· {ACCOUNT_KIND_LABEL[r.account.kind]}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs">Para esconder de vez, edite a conta e marque “Arquivada”.</p>
            </details>
          ) : null}

          {archived.length > 0 ? (
            <details className="rounded-2xl border border-border bg-surface-raised px-5 py-3 text-sm text-ink-muted">
              <summary className="cursor-pointer">Contas arquivadas ({archived.length})</summary>
              <ul className="mt-2 flex flex-col gap-1">
                {archived.map((a) => (
                  <li key={a.id} className="flex items-center justify-between">
                    <span>
                      {a.name.trim()} <span className="text-xs">· {ACCOUNT_KIND_LABEL[a.kind]}</span>
                    </span>
                    <EditButton onClick={() => setDialog({ type: 'account', accountId: a.id })} />
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function EditButton({ onClick }: { onClick: () => void }) {
  return (
    <button aria-label="Editar conta" title="Editar" onClick={onClick} className="rounded-lg p-1.5 text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink">
      <Pencil size={14} />
    </button>
  )
}

function CardLine({ accountId, onPay }: { accountId: string; onPay: () => void }) {
  const { data, accountById } = useApp()
  const card = accountById.get(accountId)
  if (!data || !card) return null
  const s = cardSummary(card, data.transactions, data.today)
  const due = dueInfo(s, data.today)
  const highlight = due.state === 'overdue' || due.state === 'today' || due.state === 'soon'
  return (
    <div className={cx('mt-3 flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs', highlight ? dueTone(due.state) : 'border-transparent bg-surface-sunken')}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-ink-muted">
        <dt>Fatura fechada</dt>
        <dd>
          <Money cents={s.closedUnpaidCents} tone={s.closedUnpaidCents > 0 ? 'expense' : 'neutral'} className="font-semibold" />
          {s.closedUnpaidCents > 0 ? (
            <span>
              {' '}
              · vencimento {dateBR(due.dueOn)}
              {highlight ? <strong className={cx('ml-1.5', due.state === 'soon' ? 'text-warning' : 'text-negative')}>{dueLabel(due)}</strong> : null}
            </span>
          ) : null}
        </dd>
        <dt>Em andamento</dt>
        <dd>
          <Money cents={s.inProgressCents} className="font-semibold" />
        </dd>
      </dl>
      <button
        onClick={onPay}
        className={cx(
          'flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition-opacity hover:opacity-90',
          s.closedUnpaidCents > 0 ? 'bg-accent text-accent-ink' : 'border border-border text-ink-muted',
        )}
      >
        <CreditCard size={14} /> Pagar
      </button>
    </div>
  )
}
