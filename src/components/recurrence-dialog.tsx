'use client'

import { useState, type FormEvent } from 'react'
import { ApiError } from '@/lib/client-api'
import { toInputMoney } from '@/lib/format'
import { parseMoneyInput } from '@/lib/money'
import { fieldErrors, updateRecurrenceSchema } from '@/lib/schemas'
import { useApp } from './data-provider'
import { Banner, Field, Sheet, cx, inputClass, useFieldErrors } from './ui'

/** Desativar resolve "termina antes da próxima data". */
const RELATED = { active: ['endDate'], nextDate: ['endDate'] } as const

/** Editar ou encerrar uma recorrência mensal. */
export function RecurrenceDialog({ recurrenceId }: { recurrenceId: string }) {
  const { data, accountById, categoryById, updateRecurrence, setDialog, reload } = useApp()
  const rule = data?.recurrences.find((r) => r.id === recurrenceId)

  const [description, setDescription] = useState(rule?.description ?? '')
  const [amountText, setAmountText] = useState(rule ? toInputMoney(rule.amountCents) : '')
  const [nextDate, setNextDate] = useState(rule?.nextDate ?? '')
  const [endDate, setEndDate] = useState(rule?.endDate ?? '')
  const [active, setActive] = useState(!(data?.inactiveRecurrenceIds ?? []).includes(recurrenceId))
  const { errors, setErrors, clearOnChange } = useFieldErrors(RELATED)
  const [failure, setFailure] = useState<ApiError | null>(null)
  const [saving, setSaving] = useState(false)

  if (!rule || !data) return null
  const category = rule.categoryId ? categoryById.get(rule.categoryId)?.name : undefined

  async function submit(e: FormEvent) {
    e.preventDefault()
    setFailure(null)
    const cents = parseMoneyInput(amountText)
    if (cents === null) {
      setErrors({ amount: 'Informe o valor' })
      return
    }
    const parsed = updateRecurrenceSchema.safeParse({
      description,
      amount: cents / 100,
      nextDate,
      endDate: endDate || null,
      active,
      expectedUpdatedAt: data?.stamps[recurrenceId] ?? '',
    })
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error))
      return
    }
    setErrors({})
    setSaving(true)
    try {
      await updateRecurrence(recurrenceId, parsed.data)
      setDialog(null)
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : new ApiError(String(err), 0)
      setErrors(apiErr.fields)
      setFailure(apiErr)
      setSaving(false)
    }
  }

  return (
    <Sheet title="Editar recorrência" onClose={() => setDialog(null)}>
      <form onSubmit={submit} onChange={clearOnChange} className="flex flex-col gap-4 p-5">
        <p className="rounded-xl bg-surface-sunken px-3.5 py-2.5 text-xs text-ink-muted">
          {rule.kind === 'income' ? 'Receita' : rule.kind === 'expense' ? 'Despesa' : 'Transferência'} mensal · {accountById.get(rule.accountId)?.name.trim()}
          {category ? ` · ${category}` : ''}. Conta e categoria não mudam aqui: para trocar, encerre esta e crie outra.
        </p>

        <Field label="Descrição" error={errors.description}>
          <input name="description" className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} autoFocus />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Valor" error={errors.amount}>
            <input name="amount" className={cx(inputClass, 'tabular text-right')} inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
          </Field>
          <Field label="Próxima data" error={errors.nextDate}>
            <input type="date" name="nextDate" className={inputClass} value={nextDate} onChange={(e) => setNextDate(e.target.value)} required />
          </Field>
        </div>

        <Field label="Termina em (opcional)" error={errors.endDate}>
          <input type="date" name="endDate" className={inputClass} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </Field>

        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="active" className="mt-1" checked={active} onChange={(e) => setActive(e.target.checked)} />
          <span>
            Ativa
            <span className="block text-xs text-ink-muted">Desmarque para encerrar: o Apps Script para de gerar lançamentos. Os já gerados continuam.</span>
          </span>
        </label>

        {failure ? (
          <Banner tone="error">
            {failure.message}
            {failure.conflict ? (
              <button
                type="button"
                className="mt-1 block font-semibold underline"
                onClick={async () => {
                  await reload(true)
                  setDialog(null)
                }}
              >
                Recarregar a planilha
              </button>
            ) : null}
          </Banner>
        ) : null}

        <button type="submit" disabled={saving} className="rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-accent-ink disabled:opacity-60">
          {saving ? 'Salvando…' : 'Salvar'}
        </button>
      </form>
    </Sheet>
  )
}
