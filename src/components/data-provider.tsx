'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Account, Category, Recurrence, Transaction } from '@/domain/types'
import type { AppData } from '@/lib/app-data'
import { ApiError, api } from '@/lib/client-api'
import type { AccountInput, CategoryInput, CreateTransactionInput, PayCardInput, UpdateRecurrenceInput, UpdateTransactionInput } from '@/lib/schemas'

/** O que a API devolve ao gravar. */
interface Saved {
  transactions: { transaction: Transaction; updatedAt: string }[]
  recurrence: Recurrence | null
  updatedAt: string
}

/** Qual diálogo está aberto. */
export type DialogState =
  | { type: 'new'; kind?: 'expense' | 'income' | 'transfer' | 'adjustment'; accountId?: string }
  | { type: 'edit'; transaction: Transaction }
  | { type: 'pay'; cardId: string }
  | { type: 'recurrence'; recurrenceId: string }
  | { type: 'account'; accountId?: string }
  | { type: 'category'; categoryId?: string; parentId?: string; kind?: 'income' | 'expense' }
  | null

interface AppContext {
  data: AppData | null
  error: ApiError | null
  loading: boolean
  /** Mês em foco nas telas (`AAAA-MM`). */
  month: string
  setMonth: (month: string) => void
  /** Conta em foco na tela de lançamentos (`null` = todas). Sobrevive à troca de aba. */
  accountFilter: string | null
  setAccountFilter: (accountId: string | null) => void
  reload: (fresh?: boolean) => Promise<void>
  create: (input: CreateTransactionInput) => Promise<void>
  update: (id: string, input: UpdateTransactionInput) => Promise<void>
  remove: (id: string) => Promise<void>
  pay: (input: PayCardInput) => Promise<void>
  updateRecurrence: (id: string, input: UpdateRecurrenceInput) => Promise<void>
  saveAccount: (input: AccountInput, id?: string) => Promise<void>
  saveCategory: (input: CategoryInput, id?: string) => Promise<void>
  dialog: DialogState
  setDialog: (dialog: DialogState) => void
  accountById: Map<string, Account>
  categoryById: Map<string, Category>
  /** Contas que aceitam lançamento novo (não arquivadas). */
  activeAccounts: Account[]
  archivedIds: Set<string>
}

const Ctx = createContext<AppContext | null>(null)

export function useApp(): AppContext {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useApp fora do DataProvider')
  return ctx
}

export function DataProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppData | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [loading, setLoading] = useState(true)
  const [chosenMonth, setMonth] = useState<string | null>(null)
  const [chosenAccount, setAccountFilter] = useState<string | null>(null)
  const [dialog, setDialog] = useState<DialogState>(null)

  const reload = useCallback(async (fresh = false) => {
    setLoading(true)
    try {
      setData(await api<AppData>(fresh ? '/api/data?fresh=1' : '/api/data'))
      setError(null)
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(String(e), 0))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  /** Aplica no estado local o que a API acabou de gravar (sem reler a planilha). */
  const applySaved = useCallback((saved: Saved) => {
    setData((d) => {
      if (!d) return d
      const stamps = { ...d.stamps }
      for (const s of saved.transactions) stamps[s.transaction.id] = s.updatedAt
      if (saved.recurrence) stamps[saved.recurrence.id] = saved.updatedAt
      return {
        ...d,
        transactions: [...d.transactions, ...saved.transactions.map((s) => s.transaction)],
        recurrences: saved.recurrence ? [...d.recurrences, saved.recurrence] : d.recurrences,
        stamps,
      }
    })
  }, [])

  const create = useCallback(
    async (input: CreateTransactionInput) => applySaved(await api<Saved>('/api/transactions', { method: 'POST', body: JSON.stringify(input) })),
    [applySaved],
  )

  const pay = useCallback(
    async (input: PayCardInput) => applySaved(await api<Saved>('/api/cards/pay', { method: 'POST', body: JSON.stringify(input) })),
    [applySaved],
  )

  const update = useCallback(async (id: string, input: UpdateTransactionInput) => {
    const res = await api<{ transaction: Transaction; updatedAt: string }>(`/api/transactions/${id}`, { method: 'PUT', body: JSON.stringify(input) })
    setData((d) =>
      d ? { ...d, transactions: d.transactions.map((t) => (t.id === id ? res.transaction : t)), stamps: { ...d.stamps, [id]: res.updatedAt } } : d,
    )
  }, [])

  const remove = useCallback(
    async (id: string) => {
      const expected = data?.stamps[id] ?? ''
      await api<void>(`/api/transactions/${id}?expected=${encodeURIComponent(expected)}`, { method: 'DELETE' })
      setData((d) => {
        if (!d) return d
        const { [id]: _gone, ...stamps } = d.stamps
        return { ...d, transactions: d.transactions.filter((t) => t.id !== id), stamps }
      })
    },
    [data],
  )

  const updateRecurrence = useCallback(async (id: string, input: UpdateRecurrenceInput) => {
    const res = await api<{ recurrence: Recurrence; inactive: boolean; updatedAt: string }>(`/api/recurrences/${id}`, { method: 'PUT', body: JSON.stringify(input) })
    setData((d) => {
      if (!d) return d
      const inactiveIds = new Set(d.inactiveRecurrenceIds)
      if (res.inactive) inactiveIds.add(id)
      else inactiveIds.delete(id)
      return {
        ...d,
        recurrences: d.recurrences.map((r) => (r.id === id ? res.recurrence : r)),
        inactiveRecurrenceIds: [...inactiveIds],
        stamps: { ...d.stamps, [id]: res.updatedAt },
      }
    })
  }, [])

  // Cadastro mexe em muita coisa de uma vez (renomear reescreve lançamentos): recarrega do servidor,
  // que já atualizou o cache com o que gravou (10 ms, sem reler a planilha).
  const saveAccount = useCallback(
    async (input: AccountInput, id?: string) => {
      await api(id ? `/api/accounts/${id}` : '/api/accounts', { method: id ? 'PUT' : 'POST', body: JSON.stringify(input) })
      await reload()
    },
    [reload],
  )
  const saveCategory = useCallback(
    async (input: CategoryInput, id?: string) => {
      await api(id ? `/api/categories/${id}` : '/api/categories', { method: id ? 'PUT' : 'POST', body: JSON.stringify(input) })
      await reload()
    },
    [reload],
  )

  const accountById = useMemo(() => new Map((data?.accounts ?? []).map((a) => [a.id, a])), [data?.accounts])
  const categoryById = useMemo(() => new Map((data?.categories ?? []).map((c) => [c.id, c])), [data?.categories])
  const archivedIds = useMemo(() => new Set(data?.archivedAccountIds ?? []), [data?.archivedAccountIds])
  const activeAccounts = useMemo(() => (data?.accounts ?? []).filter((a) => !archivedIds.has(a.id)), [data?.accounts, archivedIds])

  const value: AppContext = {
    data,
    error,
    loading,
    month: chosenMonth ?? data?.today.slice(0, 7) ?? '',
    setMonth,
    // Conta que sumiu da planilha deixa de filtrar, em vez de mostrar lista vazia.
    accountFilter: chosenAccount && accountById.has(chosenAccount) ? chosenAccount : null,
    setAccountFilter,
    reload,
    create,
    update,
    remove,
    pay,
    updateRecurrence,
    saveAccount,
    saveCategory,
    dialog,
    setDialog,
    accountById,
    categoryById,
    activeAccounts,
    archivedIds,
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
