'use client'

import { ArrowLeftRight, ChartPie, ExternalLink, FileSpreadsheet, List, LogOut } from 'lucide-react'
import type { ReactNode } from 'react'
import { LoginScreen, SpreadsheetScreen, disconnect, logout, useSession } from '@/components/connect-screens'
import { SideNav, SideShell, sideAction } from '@/components/side-shell'
import { Banner } from '@/components/ui'

const NAV = [
  { href: '/investimentos', label: 'Operações', icon: List, exact: true },
  { href: '/investimentos/estatisticas', label: 'Estatísticas', icon: ChartPie },
  { href: '/investimentos/planilha', label: 'Planilha', icon: FileSpreadsheet },
] as const

/**
 * Casca da área de Investimentos: confere login e planilha antes de mostrar as
 * telas, e dá o mesmo menu lateral de Finanças (voltar + onde se está).
 */
export function InvestmentsShell({ children }: { children: ReactNode }) {
  const [state, reload] = useSession()

  if (state.status === 'login') return <LoginScreen />
  if (state.status === 'ready' && !state.session.spreadsheets.investments) {
    return <SpreadsheetScreen module="investments" onDone={() => void reload()} />
  }

  const id = state.status === 'ready' ? state.session.spreadsheets.investments : undefined

  const switchSpreadsheet = async () => {
    await disconnect('investments')
    window.location.href = '/investimentos'
  }

  return (
    <SideShell
      area="investments"
      nav={<SideNav items={NAV} />}
      footer={
        <>
          {id ? (
            <a href={`https://docs.google.com/spreadsheets/d/${id}/edit`} target="_blank" rel="noreferrer" className={sideAction}>
              <ExternalLink size={16} /> Abrir planilha
            </a>
          ) : null}
          {id ? (
            <button onClick={() => void switchSpreadsheet()} className={sideAction}>
              <ArrowLeftRight size={16} /> Trocar planilha
            </button>
          ) : null}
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
