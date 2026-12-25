'use client'

import { ArrowLeftRight, ChartPie, ExternalLink, List, LogOut, MoreHorizontal, Plus, RefreshCw, Tags, Wallet } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, type ReactNode } from 'react'
import { api } from '@/lib/client-api'
import { LoginScreen, SpreadsheetScreen, logout } from './connect-screens'
import { useApp } from './data-provider'
import { AccountDialog, CategoryDialog } from './catalog-dialogs'
import { DueAlerts } from './due-alerts'
import { needsAttention, useCardDues } from './due'
import { PayCardDialog } from './pay-card-dialog'
import { RecurrenceDialog } from './recurrence-dialog'
import { TransactionForm } from './transaction-form'
import { Banner, cx } from './ui'

const TABS = [
  { href: '/', label: 'Lançamentos', icon: List },
  { href: '/stats', label: 'Estatísticas', icon: ChartPie },
  { href: '/accounts', label: 'Contas', icon: Wallet },
  { href: '/categories', label: 'Categorias', icon: Tags },
  { href: '/more', label: 'Mais', icon: MoreHorizontal },
] as const

/** Atalhos só valem fora de campos de texto e sem diálogo aberto. */
function useShortcuts(enabled: boolean, open: () => void) {
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement | null
      if (target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) return
      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault()
        open()
      } else if (e.key === '/') {
        const search = document.querySelector<HTMLInputElement>('[data-search]')
        if (search) {
          e.preventDefault()
          search.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled, open])
}

export function AppShell({ children }: { children: ReactNode }) {
  const { data, error, loading, reload, dialog, setDialog } = useApp()
  const pathname = usePathname()
  const attention = useCardDues().filter(needsAttention).length
  useShortcuts(Boolean(data) && dialog === null, () => setDialog({ type: 'new' }))

  const loaded = data ? new Date(data.loadedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : null

  // Antes do conteúdo: entrar com Google e ligar uma planilha.
  if (!data && error?.needs === 'login') return <LoginScreen />
  if (!data && error?.needs === 'spreadsheet') return <SpreadsheetScreen onDone={() => void reload(true)} />

  const switchSpreadsheet = async () => {
    await api<void>('/api/spreadsheet', { method: 'DELETE' })
    window.location.href = '/'
  }

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r border-border bg-surface-raised px-4 py-5">
        <p className="px-2 text-base font-semibold tracking-tight">Money Manager</p>
        <p className="px-2 text-xs text-ink-muted">Octopus</p>

        <button
          disabled={!data}
          onClick={() => setDialog({ type: 'new' })}
          className="mt-5 flex items-center justify-between rounded-xl bg-accent px-3.5 py-2.5 text-sm font-semibold text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-40"
        >
          <span className="flex items-center gap-2">
            <Plus size={16} /> Novo lançamento
          </span>
          <span className="rounded border border-accent-ink/30 px-1.5 text-[10px] font-semibold opacity-80">N</span>
        </button>

        <nav className="mt-5 flex flex-col gap-0.5" aria-label="Navegação principal">
          {TABS.map(({ href, label, icon: Icon }) => {
            const active = href === '/' ? pathname === '/' : pathname.startsWith(href)
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={cx(
                  'flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors',
                  active ? 'bg-surface-sunken text-ink' : 'text-ink-muted hover:bg-surface-sunken/60 hover:text-ink',
                )}
              >
                <Icon size={18} className={active ? 'text-accent' : ''} />
                {label}
                {href === '/accounts' && attention > 0 ? (
                  <span aria-label={`${attention} fatura(s) pedem atenção`} className="ml-auto flex size-5 items-center justify-center rounded-full bg-negative text-[11px] font-bold text-surface">
                    {attention}
                  </span>
                ) : null}
              </Link>
            )
          })}
        </nav>

        <div className="mt-auto flex flex-col gap-1 text-sm">
          {data ? (
            <a
              href={data.spreadsheetUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-2 rounded-xl px-3 py-2 text-ink-muted transition-colors hover:bg-surface-sunken/60 hover:text-ink"
            >
              <ExternalLink size={16} /> Abrir planilha
            </a>
          ) : null}
          <button
            onClick={() => void reload(true)}
            disabled={loading}
            className="flex items-center gap-2 rounded-xl px-3 py-2 text-left text-ink-muted transition-colors hover:bg-surface-sunken/60 hover:text-ink disabled:opacity-60"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Atualizar
          </button>
          {data ? (
            <button
              onClick={() => void switchSpreadsheet()}
              className="flex items-center gap-2 rounded-xl px-3 py-2 text-left text-ink-muted transition-colors hover:bg-surface-sunken/60 hover:text-ink"
            >
              <ArrowLeftRight size={16} /> Trocar planilha
            </button>
          ) : null}
          <button
            onClick={() => void logout()}
            className="flex items-center gap-2 rounded-xl px-3 py-2 text-left text-ink-muted transition-colors hover:bg-surface-sunken/60 hover:text-ink"
          >
            <LogOut size={16} /> Sair
          </button>
          {loaded ? <p className="px-3 pt-1 text-[11px] text-ink-muted">Planilha lida às {loaded}</p> : null}
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-8 py-6">
        <div className="mx-auto max-w-6xl">
          {!data && loading ? (
            <p className="py-32 text-center text-sm text-ink-muted" role="status">
              Lendo a planilha…
            </p>
          ) : !data && error ? (
            <div className="mx-auto flex max-w-xl flex-col gap-3 py-24">
              <Banner tone="error">
                <strong className="block">Não consegui abrir a planilha.</strong>
                {error.message}
              </Banner>
              <button className="self-start rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-ink" onClick={() => void reload(true)}>
                Tentar de novo
              </button>
            </div>
          ) : (
            <>
              <DueAlerts />
              {children}
            </>
          )}
        </div>
      </main>

      {data && dialog?.type === 'new' ? (
        <TransactionForm key="new" {...(dialog.kind ? { initialKind: dialog.kind } : {})} {...(dialog.accountId ? { initialAccountId: dialog.accountId } : {})} />
      ) : null}
      {data && dialog?.type === 'edit' ? <TransactionForm key={dialog.transaction.id} edit={dialog.transaction} /> : null}
      {data && dialog?.type === 'account' ? <AccountDialog key={dialog.accountId ?? 'new'} {...(dialog.accountId ? { accountId: dialog.accountId } : {})} /> : null}
      {data && dialog?.type === 'category' ? <CategoryDialog key={dialog.categoryId ?? `new-${dialog.parentId ?? ''}`} {...(dialog.categoryId ? { categoryId: dialog.categoryId } : {})} {...(dialog.parentId ? { parentId: dialog.parentId } : {})} {...(dialog.kind ? { kind: dialog.kind } : {})} /> : null}
      {data && dialog?.type === 'recurrence' ? <RecurrenceDialog key={dialog.recurrenceId} recurrenceId={dialog.recurrenceId} /> : null}
      {data && dialog?.type === 'pay' ? <PayCardDialog key={dialog.cardId} cardId={dialog.cardId} /> : null}
    </div>
  )
}
