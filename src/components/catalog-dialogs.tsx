'use client'

import { useMemo, useState, type FormEvent } from 'react'
import { ApiError } from '@/lib/client-api'
import { parseMoneyInput } from '@/lib/money'
import { ACCOUNT_CURRENCIES, accountInputSchema, categoryInputSchema, fieldErrors } from '@/lib/schemas'
import { ACCOUNT_KIND_LABEL } from '@/domain/labels'
import { useApp } from './data-provider'
import { Banner, Field, Sheet, cx, inputClass, useFieldErrors } from './ui'

type AccountKind = keyof typeof ACCOUNT_KIND_LABEL

/** Falha de gravação mostrada no pé do formulário. */
function Failure({ error }: { error: ApiError | null }) {
  return error ? <Banner tone="error">{error.message}</Banner> : null
}

/** Conta, cartão ou reserva: criar, editar, renomear e arquivar. */
export function AccountDialog({ accountId }: { accountId?: string }) {
  const { data, accountById, archivedIds, saveAccount, setDialog } = useApp()
  const account = accountId ? accountById.get(accountId) : undefined

  const [name, setName] = useState(account?.name.trim() ?? '')
  const [kind, setKind] = useState<AccountKind>(account?.kind ?? 'account')
  const [closingDay, setClosingDay] = useState(account?.closingDay?.toString() ?? '')
  const [dueDay, setDueDay] = useState(account?.dueDay?.toString() ?? '')
  const [linkedId, setLinkedId] = useState(account?.linkedAccountId ?? '')
  const [initial, setInitial] = useState('')
  const [currency, setCurrency] = useState<(typeof ACCOUNT_CURRENCIES)[number]>((account?.currency as (typeof ACCOUNT_CURRENCIES)[number]) || 'BRL')
  // Moeda só muda enquanto a conta não tem lançamento próprio (o servidor confere).
  const hasOwnEntries = Boolean(accountId && data?.transactions.some((t) => !t.tradeId && (t.accountId === accountId || t.toAccountId === accountId)))
  const isCard = kind === 'credit_card' || kind === 'debit_card'
  const [archived, setArchived] = useState(accountId ? archivedIds.has(accountId) : false)
  const { errors, setErrors, clearOnChange } = useFieldErrors()
  const [failure, setFailure] = useState<ApiError | null>(null)
  const [saving, setSaving] = useState(false)

  const linkable = (data?.accounts ?? []).filter((a) => a.id !== accountId && a.kind !== 'credit_card' && a.kind !== 'debit_card' && !archivedIds.has(a.id))

  async function submit(e: FormEvent) {
    e.preventDefault()
    setFailure(null)
    const balance = initial.trim() === '' ? null : parseMoneyInput(initial)
    if (initial.trim() !== '' && balance === null) {
      setErrors({ initialBalance: 'Valor inválido' })
      return
    }
    const parsed = accountInputSchema.safeParse({
      name,
      kind,
      closingDay: kind === 'credit_card' && closingDay !== '' ? Number(closingDay) : null,
      dueDay: kind === 'credit_card' && dueDay !== '' ? Number(dueDay) : null,
      linkedAccountId: kind === 'debit_card' ? linkedId || null : null,
      archived,
      initialBalance: !account && balance !== null ? balance / 100 : null,
      currency: isCard ? 'BRL' : currency,
    })
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error))
      return
    }
    setErrors({})
    setSaving(true)
    try {
      await saveAccount(parsed.data, accountId)
      setDialog(null)
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : new ApiError(String(err), 0)
      setErrors(apiErr.fields)
      setFailure(apiErr)
      setSaving(false)
    }
  }

  return (
    <Sheet title={account ? 'Editar conta' : 'Nova conta'} onClose={() => setDialog(null)}>
      <form onSubmit={submit} onChange={clearOnChange} className="flex flex-col gap-4 p-5">
        <Field label="Nome" error={errors.name}>
          <input name="name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
        </Field>


        <Field label="Tipo" error={errors.kind}>
          <select name="kind" className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as AccountKind)}>
            {(Object.keys(ACCOUNT_KIND_LABEL) as AccountKind[]).map((k) => (
              <option key={k} value={k}>
                {ACCOUNT_KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </Field>

        {!isCard ? (
          <Field label="Moeda" error={errors.currency}>
            <select name="currency" className={inputClass} value={currency} disabled={hasOwnEntries} onChange={(e) => setCurrency(e.target.value as (typeof ACCOUNT_CURRENCIES)[number])}>
              {ACCOUNT_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c === 'BRL' ? 'Real (R$)' : 'Dólar (US$)'}
                </option>
              ))}
            </select>
            <span className="text-xs text-ink-muted">
              {hasOwnEntries ? 'A conta já tem lançamentos: a moeda não muda mais.' : 'Saldo e lançamentos ficam nesta moeda; os totais convertem para reais.'}
            </span>
          </Field>
        ) : null}

        {kind === 'credit_card' ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Fecha no dia" error={errors.closingDay}>
              <input className={cx(inputClass, 'tabular')} inputMode="numeric" placeholder="1 a 31" value={closingDay} name="closingDay" onChange={(e) => setClosingDay(e.target.value)} />
            </Field>
            <Field label="Vence no dia" error={errors.dueDay}>
              <input className={cx(inputClass, 'tabular')} inputMode="numeric" placeholder="1 a 31" value={dueDay} name="dueDay" onChange={(e) => setDueDay(e.target.value)} />
            </Field>
          </div>
        ) : null}

        {kind === 'debit_card' ? (
          <Field label="Debita da conta" error={errors.linkedAccountId}>
            <select name="linkedAccountId" className={inputClass} value={linkedId} onChange={(e) => setLinkedId(e.target.value)}>
              <option value="">Escolha…</option>
              {linkable.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name.trim()}
                </option>
              ))}
            </select>
          </Field>
        ) : null}

        {!account ? (
          <Field label="Saldo inicial (opcional)" error={errors.initialBalance}>
            <input className={cx(inputClass, 'tabular text-right')} inputMode="decimal" placeholder="0,00" value={initial} name="initialBalance" onChange={(e) => setInitial(e.target.value)} />
            <span className="text-xs text-ink-muted">Entra como um ajuste de saldo (não conta como receita).</span>
          </Field>
        ) : (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="archived" className="mt-1" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
            <span>
              Arquivada
              <span className="block text-xs text-ink-muted">Some das listas de escolha e dos saldos; os lançamentos dela continuam valendo.</span>
            </span>
          </label>
        )}

        <Failure error={failure} />
        <button type="submit" disabled={saving} className="rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-accent-ink disabled:opacity-60">
          {saving ? 'Salvando…' : 'Salvar'}
        </button>
      </form>
    </Sheet>
  )
}

/** Categoria ou subcategoria: criar, renomear, mover de categoria principal e arquivar. */
export function CategoryDialog({ categoryId, parentId, kind: initialKind }: { categoryId?: string; parentId?: string; kind?: 'income' | 'expense' }) {
  const { data, categoryById, saveCategory, setDialog } = useApp()
  const category = categoryId ? categoryById.get(categoryId) : undefined
  const parentOfNew = parentId ? categoryById.get(parentId) : undefined

  const [name, setName] = useState(category?.name ?? '')
  const [type, setType] = useState<'income' | 'expense'>(category?.type ?? parentOfNew?.type ?? initialKind ?? 'expense')
  const [parent, setParent] = useState(category?.parentId ?? parentId ?? '')
  const [archived, setArchived] = useState(categoryId ? (data?.archivedCategoryIds ?? []).includes(categoryId) : false)
  const { errors, setErrors, clearOnChange } = useFieldErrors()
  const [failure, setFailure] = useState<ApiError | null>(null)
  const [saving, setSaving] = useState(false)

  const hasChildren = Boolean(categoryId) && (data?.categories ?? []).some((c) => c.parentId === categoryId)
  const tops = (data?.categories ?? []).filter((c) => c.type === type && c.parentId === null && c.id !== categoryId)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setFailure(null)
    const parsed = categoryInputSchema.safeParse({ name, type, parentId: parent || null, archived })
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error))
      return
    }
    setErrors({})
    setSaving(true)
    try {
      await saveCategory(parsed.data, categoryId)
      setDialog(null)
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : new ApiError(String(err), 0)
      setErrors(apiErr.fields)
      setFailure(apiErr)
      setSaving(false)
    }
  }

  return (
    <Sheet title={category ? 'Editar categoria' : parentOfNew ? `Nova subcategoria de ${parentOfNew.name}` : 'Nova categoria'} onClose={() => setDialog(null)}>
      <form onSubmit={submit} onChange={clearOnChange} className="flex flex-col gap-4 p-5">
        <Field label="Nome" error={errors.name}>
          <input name="name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Tipo" error={errors.type}>
            <select
              name="type"
              className={inputClass}
              value={type}
              disabled={Boolean(category) || Boolean(parentOfNew)}
              onChange={(e) => {
                setType(e.target.value as 'income' | 'expense')
                setParent('')
              }}
            >
              <option value="expense">Despesa</option>
              <option value="income">Receita</option>
            </select>
          </Field>
          <Field label="Categoria principal" error={errors.parentId}>
            <select name="parentId" className={inputClass} value={parent} disabled={hasChildren} onChange={(e) => setParent(e.target.value)}>
              <option value="">Nenhuma (é principal)</option>
              {tops.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {category ? <p className="-mt-2 text-xs text-ink-muted">O tipo não muda depois de criada{hasChildren ? '; e, tendo subcategorias, ela não pode virar subcategoria' : ''}.</p> : null}

        {category ? (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="archived" className="mt-1" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
            <span>
              Arquivada
              <span className="block text-xs text-ink-muted">Some da lista de escolha ao lançar; os lançamentos antigos continuam com ela.</span>
            </span>
          </label>
        ) : null}

        <Failure error={failure} />
        <button type="submit" disabled={saving} className="rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-accent-ink disabled:opacity-60">
          {saving ? 'Salvando…' : 'Salvar'}
        </button>
      </form>
    </Sheet>
  )
}
