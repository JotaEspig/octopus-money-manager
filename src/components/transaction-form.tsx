'use client'

import { Repeat } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import type { Category, Transaction } from '@/domain/types'
import { ApiError } from '@/lib/client-api'
import { toInputMoney } from '@/lib/format'
import { formatBRL, parseMoneyInput, splitCents } from '@/lib/money'
import { createTransactionSchema, fieldErrors, updateTransactionSchema } from '@/lib/schemas'
import { useApp } from './data-provider'
import { Banner, Field, Segmented, Sheet, cx, inputClass, useFieldErrors } from './ui'

type Kind = 'expense' | 'income' | 'transfer' | 'adjustment'

const LAST_ACCOUNT_KEY = 'money.lastAccountId'

/** Regras de dois campos: mexer num resolve o erro do outro. */
const RELATED = {
  accountId: ['toAccountId'],
  toAccountId: ['accountId'],
  installments: ['repeatMonthly'],
  repeatMonthly: ['installments'],
} as const

function rememberAccount(id: string) {
  try {
    localStorage.setItem(LAST_ACCOUNT_KEY, id)
  } catch {
    /* sem storage (janela privada): só perde a conveniência */
  }
}

function lastAccount(): string | null {
  try {
    return localStorage.getItem(LAST_ACCOUNT_KEY)
  } catch {
    return null
  }
}

/** Categorias do tipo, com as filhas agrupadas sob a de topo. */
function categoryOptions(categories: readonly Category[], type: 'income' | 'expense', hidden: ReadonlySet<string>, keep: string | null) {
  // Arquivadas somem da lista, exceto a que este lançamento já usa (senão a edição perderia o valor).
  const ofType = categories.filter((c) => c.type === type && (!hidden.has(c.id) || c.id === keep)).sort((a, b) => a.order - b.order)
  return ofType
    .filter((c) => c.parentId === null)
    .map((top) => ({ top, children: ofType.filter((c) => c.parentId === top.id) }))
}

export function TransactionForm({ edit, initialKind, initialAccountId }: { edit?: Transaction; initialKind?: Kind; initialAccountId?: string }) {
  const { data, create, update, remove, setDialog, reload, activeAccounts, accountById } = useApp()
  const today = data?.today ?? ''

  const [kind, setKind] = useState<Kind>(edit?.kind ?? initialKind ?? 'expense')
  const [date, setDate] = useState(edit?.date ?? today)
  const [amountText, setAmountText] = useState(edit ? toInputMoney(edit.amountCents) : '')
  const [accountId, setAccountId] = useState(() => {
    if (edit) return edit.accountId
    const preferred = initialAccountId ?? lastAccount()
    if (preferred && activeAccounts.some((a) => a.id === preferred)) return preferred
    return (activeAccounts.find((a) => a.kind === 'account') ?? activeAccounts[0])?.id ?? ''
  })
  const [toAccountId, setToAccountId] = useState(edit?.toAccountId ?? '')
  const [toAmountText, setToAmountText] = useState(edit?.toAmountCents !== undefined ? toInputMoney(edit.toAmountCents) : '')
  const [categoryId, setCategoryId] = useState(edit?.categoryId ?? '')
  const [description, setDescription] = useState(edit?.description ?? '')
  const [tagsText, setTagsText] = useState(edit?.tags.join(', ') ?? '')
  const [exclude, setExclude] = useState(edit?.excludeFromReports ?? false)
  const [installments, setInstallments] = useState('1')
  const [repeat, setRepeat] = useState(false)
  const [more, setMore] = useState(Boolean(edit?.excludeFromReports || edit?.tags.length))

  const { errors, setErrors, clearOnChange } = useFieldErrors(RELATED)
  const [failure, setFailure] = useState<ApiError | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const isEdit = Boolean(edit)
  const categories = useMemo(
    () => (kind === 'income' || kind === 'expense' ? categoryOptions(data?.categories ?? [], kind, new Set(data?.archivedCategoryIds ?? []), edit?.categoryId ?? null) : []),
    [data?.categories, data?.archivedCategoryIds, kind, edit?.categoryId],
  )
  // Conta de uma edição pode ser arquivada: continua na lista para não "perder" o valor.
  const accountChoices = useMemo(
    () => (edit && !activeAccounts.some((a) => a.id === edit.accountId) ? [...activeAccounts, ...(accountById.get(edit.accountId) ? [accountById.get(edit.accountId)!] : [])] : activeAccounts),
    [edit, activeAccounts, accountById],
  )

  const cents = parseMoneyInput(amountText)
  const n = Number(installments) || 1
  // Câmbio: transferência entre contas de moedas diferentes — cada lado na sua.
  const fromCurrency = accountById.get(accountId)?.currency || 'BRL'
  const toCurrency = kind === 'transfer' && toAccountId ? accountById.get(toAccountId)?.currency || 'BRL' : fromCurrency
  const exchange = kind === 'transfer' && fromCurrency !== toCurrency
  const toCents = exchange ? parseMoneyInput(toAmountText) : null
  // Taxa sempre como reais por unidade estrangeira (o jeito que se fala).
  const rate =
    exchange && cents && toCents
      ? fromCurrency === 'BRL'
        ? cents / toCents
        : toCurrency === 'BRL'
          ? toCents / cents
          : null
      : null
  const foreign = fromCurrency === 'BRL' ? toCurrency : fromCurrency
  const perInstallment = cents !== null && n > 1 ? (splitCents(Math.abs(cents), n)[0] ?? null) : null

  function changeKind(next: Kind) {
    setKind(next)
    setCategoryId('') // categoria de despesa não serve para receita
    setErrors({})
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setFailure(null)
    if (cents === null) {
      setErrors({ amount: 'Informe o valor' })
      return
    }
    const common = {
      kind,
      date,
      accountId,
      toAccountId: kind === 'transfer' ? toAccountId || null : null,
      categoryId: categoryId || null,
      amount: cents / 100,
      toAmount: exchange ? (toCents === null ? null : toCents / 100) : null,
      description,
      tags: tagsText.split(',').map((t) => t.trim()).filter(Boolean),
      excludeFromReports: exclude,
    }

    // Mesmos schemas do servidor: o que a rota recusaria, recusamos aqui antes.
    const parsed = isEdit
      ? updateTransactionSchema.safeParse({ ...common, expectedUpdatedAt: data?.stamps[edit!.id] ?? '' })
      : createTransactionSchema.safeParse({ ...common, installments: n, repeatMonthly: exchange ? false : repeat })
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error))
      return
    }
    if (exchange && toCents === null) {
      setErrors({ toAmount: `Informe quanto entrou em ${toCurrency}` })
      return
    }
    setErrors({})
    setSaving(true)
    try {
      if (isEdit) await update(edit!.id, parsed.data as Parameters<typeof update>[1])
      else await create(parsed.data as Parameters<typeof create>[0])
      rememberAccount(accountId)
      setDialog(null)
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : new ApiError(String(err), 0)
      setErrors(apiErr.fields)
      setFailure(apiErr)
      setSaving(false)
    }
  }

  async function onDelete() {
    if (!edit) return
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    setSaving(true)
    try {
      await remove(edit.id)
      setDialog(null)
    } catch (err) {
      setFailure(err instanceof ApiError ? err : new ApiError(String(err), 0))
      setSaving(false)
    }
  }

  const title = isEdit ? 'Editar lançamento' : 'Novo lançamento'
  const baseLabel = kind === 'adjustment' ? 'Diferença (use - para diminuir)' : exchange ? 'Saiu' : n > 1 && !isEdit ? 'Valor total' : 'Valor'
  const amountLabel = fromCurrency === 'BRL' && !exchange ? baseLabel : `${baseLabel} (${fromCurrency})`

  return (
    <Sheet title={title} onClose={() => setDialog(null)}>
      <form onSubmit={submit} onChange={clearOnChange} className="flex flex-col gap-4 p-5">
        {isEdit ? null : (
          <Segmented<Kind>
            value={kind}
            onChange={changeKind}
            options={[
              { value: 'expense', label: 'Despesa', tone: 'expense' },
              { value: 'income', label: 'Receita', tone: 'income' },
              { value: 'transfer', label: 'Transf.' },
              { value: 'adjustment', label: 'Ajuste' },
            ]}
          />
        )}

        {edit?.installment ? (
          <Banner>
            Parcela {edit.installment.number}/{edit.installment.total}: a alteração vale só para esta parcela.
          </Banner>
        ) : null}

        <div className="grid grid-cols-2 gap-3">
          <Field label="Data" error={errors.date}>
            <input type="date" name="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} required />
          </Field>
          <Field label={amountLabel} error={errors.amount}>
            <input
              name="amount"
              className={cx(inputClass, 'tabular text-right')}
              inputMode="decimal"
              placeholder="0,00"
              autoFocus={!isEdit}
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
            />
          </Field>
        </div>

        {perInstallment !== null ? (
          <p className="-mt-2 text-xs text-ink-muted">
            {n}× de {formatBRL(perInstallment)} (a primeira na data acima, as demais a cada mês).
          </p>
        ) : null}

        <div className="grid grid-cols-2 gap-3">
        <Field label={kind === 'transfer' ? 'De' : 'Conta'} error={errors.accountId}>
          <select name="accountId" className={inputClass} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accountChoices.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name.trim()}
              </option>
            ))}
          </select>
        </Field>

        {kind === 'transfer' ? (
          <Field label="Para" error={errors.toAccountId}>
            <select name="toAccountId" className={inputClass} value={toAccountId} onChange={(e) => setToAccountId(e.target.value)}>
              <option value="">Escolha…</option>
              {accountChoices
                .filter((a) => a.id !== accountId)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name.trim()}
                  </option>
                ))}
            </select>
          </Field>
        ) : null}

        {exchange ? (
          <Field label={`Entrou (${toCurrency})`} error={errors.toAmount}>
            <input
              name="toAmount"
              className={cx(inputClass, 'tabular text-right')}
              inputMode="decimal"
              placeholder="0,00"
              value={toAmountText}
              onChange={(e) => setToAmountText(e.target.value)}
            />
          </Field>
        ) : null}

        {exchange ? (
          <p className="col-span-2 -mt-1 text-xs text-ink-muted">
            Câmbio {fromCurrency} → {toCurrency}
            {rate ? ` · R$ ${rate.toLocaleString('pt-BR', { minimumFractionDigits: 4, maximumFractionDigits: 4 })} por ${foreign}` : ''}
          </p>
        ) : null}

        {kind === 'income' || kind === 'expense' ? (
          <Field label="Categoria" error={errors.categoryId}>
            <select name="categoryId" className={inputClass} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Sem categoria</option>
              {categories.map(({ top, children }) =>
                children.length === 0 ? (
                  <option key={top.id} value={top.id}>
                    {top.name}
                  </option>
                ) : (
                  <optgroup key={top.id} label={top.name}>
                    <option value={top.id}>{top.name} (geral)</option>
                    {children.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </optgroup>
                ),
              )}
            </select>
          </Field>
        ) : null}
        </div>

        <Field label="Descrição" error={errors.description}>
          <input name="description" className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} />
        </Field>

        {more ? (
          <div className="flex flex-col gap-4 rounded-xl bg-surface-sunken p-3">
            <Field label="Tags (separadas por vírgula)" error={errors.tags}>
              <input name="tags" className={inputClass} value={tagsText} onChange={(e) => setTagsText(e.target.value)} />
            </Field>

            {!isEdit && kind === 'expense' ? (
              <Field label="Parcelas" error={errors.installments}>
                <select name="installments" className={inputClass} value={installments} onChange={(e) => setInstallments(e.target.value)} disabled={repeat}>
                  {Array.from({ length: 24 }, (_, i) => i + 1).map((k) => (
                    <option key={k} value={k}>
                      {k === 1 ? 'À vista' : `${k}x`}
                    </option>
                  ))}
                </select>
              </Field>
            ) : null}

            {!isEdit && !exchange && (kind === 'income' || kind === 'expense' || kind === 'transfer') ? (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="repeatMonthly" checked={repeat} disabled={n > 1} onChange={(e) => setRepeat(e.target.checked)} />
                <Repeat size={14} className="text-ink-muted" /> Repetir todo mês
              </label>
            ) : null}

            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="excludeFromReports" className="mt-1" checked={exclude} onChange={(e) => setExclude(e.target.checked)} />
              <span>
                Fora dos relatórios
                <span className="block text-xs text-ink-muted">Altera o saldo, mas não entra em receitas, despesas nem gráficos (resgates, reembolsos).</span>
              </span>
            </label>
          </div>
        ) : (
          <button type="button" className="self-start text-sm font-medium text-accent" onClick={() => setMore(true)}>
            {isEdit ? 'Mais opções' : 'Parcelas, repetição e mais'}
          </button>
        )}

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
                Recarregar os dados
              </button>
            ) : null}
          </Banner>
        ) : null}

        <div className="flex gap-2 pt-1">
          {isEdit ? (
            <button
              type="button"
              onClick={onDelete}
              disabled={saving}
              className={cx(
                'rounded-xl border px-4 py-3 text-sm font-semibold',
                confirmDelete ? 'border-negative bg-negative text-surface' : 'border-border text-negative',
              )}
            >
              {confirmDelete ? 'Confirmar exclusão' : 'Excluir'}
            </button>
          ) : null}
          <button
            type="submit"
            disabled={saving}
            className="flex-1 rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-accent-ink disabled:opacity-60"
          >
            {saving ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
      </form>
    </Sheet>
  )
}
