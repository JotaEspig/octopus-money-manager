'use client'

import { ArrowRight, LogOut } from 'lucide-react'
import Link from 'next/link'
import { LoginScreen, PRODUCT, logout, useSession } from '@/components/connect-screens'
import { DriveCard } from '@/components/drive-card'
import { AREAS, type Area } from '@/components/side-shell'
import { Banner } from '@/components/ui'

/**
 * Menu principal: Visão geral (só leitura, as duas áreas), Finanças e
 * Investimentos.
 */
export default function HomePage() {
  const [state] = useSession()

  if (state.status === 'login') return <LoginScreen />
  if (state.status === 'error') {
    return (
      <div className="mx-auto max-w-xl px-4 py-24">
        <Banner tone="error">{state.message}</Banner>
      </div>
    )
  }
  if (state.status === 'loading') {
    return (
      <p className="py-32 text-center text-sm text-ink-muted" role="status">
        Carregando…
      </p>
    )
  }

  const { session } = state

  return (
    <div className="mx-auto flex min-h-screen max-w-5xl flex-col px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{PRODUCT}</h1>
          <p className="text-sm text-ink-muted">{session.email}</p>
        </div>
        <div className="flex items-center gap-1 text-sm">
          <button
            onClick={() => void logout()}
            className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink"
          >
            <LogOut size={16} /> Sair
          </button>
        </div>
      </header>

      <nav aria-label="Menu principal" className="mt-10 grid gap-4 md:grid-cols-3">
        {(Object.keys(AREAS) as Area[]).map((area) => {
          const { label, href, icon: Icon, description } = AREAS[area]
          return (
            <Link
              key={area}
              href={href}
              className="group flex flex-col gap-4 rounded-2xl border border-border bg-surface-raised p-6 transition-colors hover:border-accent/60"
            >
              <span className="flex size-11 items-center justify-center rounded-xl bg-accent/15 text-accent">
                <Icon size={22} />
              </span>
              <div className="flex flex-col gap-1">
                <h2 className="text-lg font-semibold tracking-tight">{label}</h2>
                <p className="text-sm text-ink-muted">{description}</p>
              </div>
              <span className="mt-auto inline-flex items-center gap-1.5 text-sm font-medium text-accent">
                Abrir
                <ArrowRight size={15} className="transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          )
        })}
      </nav>

      <div className="mt-6">
        <DriveCard />
      </div>
    </div>
  )
}
