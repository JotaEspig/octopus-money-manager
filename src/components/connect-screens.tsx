'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ApiError, api } from '@/lib/client-api'
import { Banner, cx } from './ui'

export const primaryButton =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-50'
export const secondaryButton =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-surface-raised px-4 py-2.5 text-sm font-semibold transition-colors hover:bg-surface-sunken disabled:opacity-50'

/** Nome do produto que une os dois módulos. */
export const PRODUCT = 'Octopus'

function Frame({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className={cx('flex w-full flex-col gap-5 rounded-2xl border border-border bg-surface-raised p-7 shadow-sm', wide ? 'max-w-3xl' : 'max-w-md')}>
        <div>
          <p className="text-lg font-semibold tracking-tight">{PRODUCT}</p>
          <p className="text-xs text-ink-muted">Finanças e investimentos</p>
        </div>
        {children}
      </div>
    </div>
  )
}

/** Logo do Google em SVG (as quatro cores oficiais do botão "Fazer login com o Google"). */
function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.7 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.6c0-1.6-.1-3.1-.4-4.6H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17z" />
      <path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.6 10.7l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.2-13.5-10l-7.9 6.1C6.6 42.6 14.6 48 24 48z" />
    </svg>
  )
}

export function LoginScreen() {
  const [authError, setAuthError] = useState<string | null>(null)
  useEffect(() => {
    // Erro devolvido pelo callback do OAuth; some da URL depois de lido.
    const url = new URL(window.location.href)
    const e = url.searchParams.get('auth_error')
    if (e) {
      setAuthError(e)
      url.searchParams.delete('auth_error')
      window.history.replaceState(null, '', url)
    }
  }, [])

  return (
    <Frame>
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold tracking-tight">Seu dinheiro, num lugar só</h1>
        <p className="text-sm text-ink-muted">
          Finanças do dia a dia e carteira de investimentos num lugar só. Entre com a conta Google; se quiser, depois conecte o Google Drive para ter backup automático.
        </p>
      </div>
      {authError ? <Banner tone="error">{authError}</Banner> : null}
      <a href="/api/auth/login" className={secondaryButton}>
        <GoogleMark /> Entrar com o Google
      </a>
      <p className="text-xs text-ink-muted">O login só pede seu nome e e-mail.</p>
    </Frame>
  )
}

export interface SessionInfo {
  email: string
}

/** Estado do login, lido de `/api/session`. `login` = ninguém entrou (ou a sessão expirou). */
export type SessionState = { status: 'loading' } | { status: 'login' } | { status: 'error'; message: string } | { status: 'ready'; session: SessionInfo }

export function useSession(): [SessionState, () => Promise<void>] {
  const [state, setState] = useState<SessionState>({ status: 'loading' })
  const reload = useCallback(async () => {
    try {
      setState({ status: 'ready', session: await api<SessionInfo>('/api/session') })
    } catch (e) {
      if (e instanceof ApiError && e.needs === 'login') setState({ status: 'login' })
      else setState({ status: 'error', message: e instanceof Error ? e.message : String(e) })
    }
  }, [])
  useEffect(() => {
    void reload()
  }, [reload])
  return [state, reload]
}

export async function logout(): Promise<void> {
  await api<void>('/api/auth/logout', { method: 'POST' }).catch(() => undefined)
  window.location.href = '/'
}
