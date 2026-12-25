'use client'

import { ChartNoAxesCombined, ChevronLeft, LayoutDashboard, Wallet, type LucideIcon } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'
import { PRODUCT } from './connect-screens'
import { cx } from './ui'

/** As três áreas do menu principal. */
export type Area = 'overview' | 'finance' | 'investments'

export const AREAS: Record<Area, { label: string; href: string; icon: LucideIcon; description: string }> = {
  overview: {
    label: 'Visão geral',
    href: '/visao-geral',
    icon: LayoutDashboard,
    description: 'Patrimônio total somando finanças e investimentos. Só leitura.',
  },
  finance: {
    label: 'Finanças',
    href: '/financas',
    icon: Wallet,
    description: 'Contas, cartões, lançamentos e estatísticas do dia a dia.',
  },
  investments: {
    label: 'Investimentos',
    href: '/investimentos',
    icon: ChartNoAxesCombined,
    description: 'Operações da carteira e a planilha que calcula tudo.',
  },
}

/** Topo do menu lateral: voltar ao menu principal e dizer em que área se está. */
export function AreaHeader({ area }: { area: Area }) {
  const { label, icon: Icon } = AREAS[area]
  return (
    <div className="flex flex-col gap-3">
      <Link
        href="/"
        className="inline-flex items-center gap-1 self-start rounded-lg px-2 py-1 text-xs font-medium text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink"
      >
        <ChevronLeft size={14} /> Menu principal
      </Link>
      <div className="flex items-center gap-2.5 px-2">
        <span className="flex size-8 items-center justify-center rounded-lg bg-accent/15 text-accent">
          <Icon size={18} />
        </span>
        <div>
          <p className="text-base font-semibold leading-tight tracking-tight">{label}</p>
          <p className="text-xs text-ink-muted">{PRODUCT}</p>
        </div>
      </div>
    </div>
  )
}

export const sideItem = 'flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors'
export const sideAction = 'flex items-center gap-2 rounded-xl px-3 py-2 text-left text-sm text-ink-muted transition-colors hover:bg-surface-sunken/60 hover:text-ink disabled:opacity-60'

export interface NavEntry {
  href: string
  label: string
  icon: LucideIcon
  /** Só esta rota exata (para a raiz da área); senão, também as filhas. */
  exact?: boolean
  badge?: ReactNode
}

export function SideNav({ items }: { items: readonly NavEntry[] }) {
  const pathname = usePathname()
  return (
    <nav className="mt-5 flex flex-col gap-0.5" aria-label="Navegação da área">
      {items.map(({ href, label, icon: Icon, exact, badge }) => {
        const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`)
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={cx(sideItem, active ? 'bg-surface-sunken text-ink' : 'text-ink-muted hover:bg-surface-sunken/60 hover:text-ink')}
          >
            <Icon size={18} className={active ? 'text-accent' : ''} />
            {label}
            {badge}
          </Link>
        )
      })}
    </nav>
  )
}

/** Casca com menu lateral fixo: cabeçalho da área, navegação, ações no rodapé. */
export function SideShell({ area, top, nav, footer, children }: { area: Area; top?: ReactNode; nav?: ReactNode; footer?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r border-border bg-surface-raised px-4 py-5">
        <AreaHeader area={area} />
        {top}
        {nav}
        <div className="mt-auto flex flex-col gap-1 text-sm">{footer}</div>
      </aside>
      <main className="min-w-0 flex-1 px-8 py-6">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  )
}
