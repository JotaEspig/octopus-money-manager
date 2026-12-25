'use client'

import { useMemo, useState, type FormEvent } from 'react'
import { cardSummary } from '@/domain/card'
import { ApiError } from '@/lib/client-api'
import { dateBR, toInputMoney } from '@/lib/format'
import { formatBRL, parseMoneyInput } from '@/lib/money'
import { fieldErrors, payCardSchema } from '@/lib/schemas'
import { useApp } from './data-provider'
import { Banner, Field, Money, Sheet, cx, inputClass, useFieldErrors } from './ui'

/** Pagar a fatura = transferência da conta escolhida para o cartão. */
export function PayCardDialog({ cardId }: { cardId: string }) {
  const { data, accountById, activeAccounts, pay, setDialog } = useApp()
  const card = accountById.get(cardId)
  const today = data?.today ?? ''

  const summary = useMemo(
    () => (card && data && card.kind === 'credit_card' ? cardSummary(card, data.transactions, today) : null),
    [card, data, today],
  )

  const sources = activeAccounts.filter((a) => a.id !== cardId && a.kind !== 'credit_card')
  const [fromId, setFromId] = useState(() => (sources.find((a) => a.kind === 'account') ?? sources[0])?.id ?? '')
  const [amountText, setAmountText] = useState(summary && summary.closedUnpaidCents > 0 ? toInputMoney(summary.closedUnpaidCents) : '')
  const [date, setDate] = useState(today)
  const { errors, setErrors, clearOnChange } = useFieldErrors()
  const [failure, setFailure] = useState<ApiError | null>(null)
  const [saving, setSaving] = useState(false)

  if (!card || !summary) return null

  async function submit(e: FormEvent) {
    e.preventDefault()
    setFailure(null)
    const cents = parseMoneyInput(amountText)
    if (cents === null) {
      setErrors({ amount: 'Informe o valor' })
      return
    }
    const parsed = payCardSchema.safeParse({ cardId, fromAccountId: fromId, date, amount: cents / 100 })
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error))
      return
    }
    setErrors({})
    setSaving(true)
    try {
      await pay(parsed.data)
      setDialog(null)
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : new ApiError(String(err), 0)
      setErrors(apiErr.fields)
      setFailure(apiErr)
      setSaving(false)
    }
  }

  return (
    <Sheet title={`Pagar fatura — ${card.name.trim()}`} onClose={() => setDialog(null)}>
      <form onSubmit={submit} onChange={clearOnChange} className="flex flex-col gap-4 p-5">
        <dl className="grid grid-cols-2 gap-3 rounded-xl bg-surface-sunken p-3 text-sm">
          <div>
            <dt className="text-xs text-ink-muted">Fatura fechada a pagar</dt>
            <dd className="font-semibold">
              <Money cents={summary.closedUnpaidCents} tone={summary.closedUnpaidCents > 0 ? 'expense' : 'neutral'} />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-ink-muted">Vencimento</dt>
            <dd className="font-semibold tabular">{dateBR(summary.dueOn)}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-xs text-ink-muted">Em andamento (até hoje)</dt>
            <dd className="tabular">{formatBRL(summary.inProgressCents)}</dd>
          </div>
        </dl>

        <Field label="Pagar com a conta" error={errors.fromAccountId}>
          <select name="fromAccountId" className={inputClass} value={fromId} onChange={(e) => setFromId(e.target.value)}>
            {sources.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name.trim()}
              </option>
            ))}
          </select>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Valor" error={errors.amount}>
            <input
              name="amount"
              className={cx(inputClass, 'tabular text-right')}
              inputMode="decimal"
              placeholder="0,00"
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              autoFocus
            />
          </Field>
          <Field label="Data do pagamento" error={errors.date}>
            <input type="date" name="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} required />
          </Field>
        </div>

        {failure ? <Banner tone="error">{failure.message}</Banner> : null}

        <button type="submit" disabled={saving} className="rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-accent-ink disabled:opacity-60">
          {saving ? 'Registrando…' : 'Registrar pagamento'}
        </button>
      </form>
    </Sheet>
  )
}
