'use client'

import { ChartPie, List, LogOut, SlidersHorizontal } from 'lucide-react'
import type { ReactNode } from 'react'
import { LoginScreen, logout, useSession } from '@/components/connect-screens'
import { SideNav, SideShell, sideAction } from '@/components/side-shell'
import { Banner } from '@/components/ui'

const NAV = [
  { href: '/investimentos', label: 'Operações', icon: List, exact: true },
  { href: '/investimentos/estatisticas', label: 'Estatísticas', icon: ChartPie },
  { href: '/investimentos/cadastro', label: 'Cadastro', icon: SlidersHorizontal },
] as const

/**
 * Casca da área de Investimentos: confere o login antes de mostrar as telas e
 * dá o mesmo menu lateral de Finanças (voltar + onde se está).
 */
export function InvestmentsShell({ children }: { children: ReactNode }) {
  const [state] = useSession()
  if (state.status === 'login') return <LoginScreen />

  return (
    <SideShell
      area="investments"
      nav={<SideNav items={NAV} />}
      footer={
        <>
          <button onClick={() => void logout()} className={sideAction}>
            <LogOut size={16} /> Sair
          </button>
        </>
      }
    >
      {state.status === 'loading' ? (
        <p className="py-32 text-center text-sm text-ink-muted" role="status">
          Carregando…
        </p>
      ) : state.status === 'error' ? (
        <div className="mx-auto max-w-xl py-24">
          <Banner tone="error">{state.message}</Banner>
        </div>
      ) : (
        children
      )}
    </SideShell>
  )
}
