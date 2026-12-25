'use client'

import { ArrowRight, LogOut, Settings2 } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { LoginScreen, PRODUCT, SetupScreen, logout, useSession } from '@/components/connect-screens'
import { AREAS, type Area } from '@/components/side-shell'
import { Banner } from '@/components/ui'
import { MODULES, type Module } from '@/lib/modules'

/** "Configurar depois" vale até fechar a aba: na próxima visita, a tela volta a pedir. */
const SKIP_KEY = 'octopus:setup-skipped'

function readSkipped(): boolean {
  try {
    return sessionStorage.getItem(SKIP_KEY) === '1'
  } catch {
    return false
  }
}

const AREA_MODULE: Partial<Record<Area, Module>> = { finance: 'finance', investments: 'investments' }

/**
 * Menu principal: Visão geral (só leitura, as duas planilhas), Finanças e
 * Investimentos. Logo depois do login, se falta alguma planilha, mostra a
 * configuração das duas no lugar do menu.
 */
export default function HomePage() {
  const [state, reload] = useSession()
  const [setupOpen, setSetupOpen] = useState<boolean | null>(null)

  useEffect(() => {
    if (state.status !== 'ready' || setupOpen !== null) return
    const missing = MODULES.some((m) => !state.session.spreadsheets[m])
    const none = MODULES.every((m) => !state.session.spreadsheets[m])
    setSetupOpen(none || (missing && !readSkipped()))
  }, [state, setupOpen])

  if (state.status === 'login') return <LoginScreen />
  if (state.status === 'error') {
    return (
      <div className="mx-auto max-w-xl px-4 py-24">
        <Banner tone="error">{state.message}</Banner>
      </div>
    )
  }
  if (state.status === 'loading' || setupOpen === null) {
    return (
      <p className="py-32 text-center text-sm text-ink-muted" role="status">
        Carregando…
      </p>
    )
  }

  const { session } = state
  if (setupOpen) {
    return (
      <SetupScreen
        session={session}
        onChanged={() => void reload()}
        onContinue={() => {
          try {
            sessionStorage.setItem(SKIP_KEY, '1')
          } catch {
            // Sem sessionStorage a tela só volta a pedir na próxima visita.
          }
          setSetupOpen(false)
        }}
      />
    )
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-5xl flex-col px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{PRODUCT}</h1>
          <p className="text-sm text-ink-muted">{session.email}</p>
        </div>
        <div className="flex items-center gap-1 text-sm">
          <button
            onClick={() => setSetupOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink"
          >
            <Settings2 size={16} /> Planilhas
          </button>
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
          const module = AREA_MODULE[area]
          const pending = module ? !session.spreadsheets[module] : false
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
                {pending ? 'Configurar planilha' : 'Abrir'}
                <ArrowRight size={15} className="transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          )
        })}
      </nav>
    </div>
  )
}
