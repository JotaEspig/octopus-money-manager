'use client'

import { ExternalLink, FilePlus2, FolderOpen, LogOut } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ApiError, api } from '@/lib/client-api'
import { pickSpreadsheet } from './picker'
import { Banner } from './ui'

const primary = 'inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-50'
const secondary =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-surface-raised px-4 py-2.5 text-sm font-semibold transition-colors hover:bg-surface-sunken disabled:opacity-50'

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="flex w-full max-w-md flex-col gap-5 rounded-2xl border border-border bg-surface-raised p-7 shadow-sm">
        <div>
          <p className="text-lg font-semibold tracking-tight">Money Manager</p>
          <p className="text-xs text-ink-muted">Octopus</p>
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
        <h1 className="text-xl font-semibold tracking-tight">Suas finanças numa planilha sua</h1>
        <p className="text-sm text-ink-muted">
          Entre com a conta Google. Os dados ficam numa planilha do <strong className="font-medium text-ink">seu</strong> Google Drive, que você também pode editar à mão.
        </p>
      </div>
      {authError ? <Banner tone="error">{authError}</Banner> : null}
      <a href="/api/auth/login" className={secondary}>
        <GoogleMark /> Entrar com o Google
      </a>
      <p className="text-xs text-ink-muted">
        O app só pede acesso às planilhas que ele criar ou que você escolher, e permissão para instalar o script de automação dentro delas.
      </p>
    </Frame>
  )
}

interface SessionInfo {
  email: string
  spreadsheetId: string | null
  picker: { apiKey: string; appId: string } | null
}

interface ConnectReport {
  spreadsheetId: string
  title: string
  url: string
  installed: boolean
  script: { status: string; scriptId: string; editorUrl: string } | { error: string }
}

export async function logout(): Promise<void> {
  await api<void>('/api/auth/logout', { method: 'POST' }).catch(() => undefined)
  window.location.href = '/'
}

export function SpreadsheetScreen({ onDone }: { onDone: () => void }) {
  const [session, setSession] = useState<SessionInfo | null>(null)
  const [busy, setBusy] = useState<'create' | 'pick' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<ConnectReport | null>(null)

  useEffect(() => {
    api<SessionInfo>('/api/session').then(setSession, (e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [])

  const connect = async (body: object, kind: 'create' | 'pick') => {
    setBusy(kind)
    setError(null)
    try {
      setDone(await api<ConnectReport>('/api/spreadsheet', { method: 'POST', body: JSON.stringify(body) }))
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  const pick = async () => {
    if (!session?.picker) return
    setBusy('pick')
    setError(null)
    try {
      const { accessToken } = await api<{ accessToken: string }>('/api/session/token')
      const chosen = await pickSpreadsheet(session.picker, accessToken)
      if (chosen) await connect({ action: 'select', id: chosen.id }, 'pick')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  if (done) {
    const scriptOk = !('error' in done.script)
    return (
      <Frame>
        <div className="flex flex-col gap-2">
          <h1 className="text-xl font-semibold tracking-tight">Planilha pronta</h1>
          <p className="text-sm text-ink-muted">
            “{done.title}” {done.installed ? 'foi preparada com as abas do app.' : 'já tinha as abas do app.'}
          </p>
        </div>
        {scriptOk ? (
          <div className="rounded-xl border border-border bg-surface-sunken p-4 text-sm">
            <p className="font-medium">Último passo, uma vez só: ativar as recorrências diárias</p>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-ink-muted">
              <li>Abra a planilha (botão abaixo).</li>
              <li>
                No menu <strong className="text-ink">Money Manager</strong>, clique em <strong className="text-ink">Instalar gatilho diário</strong>.
              </li>
              <li>Autorize quando o Google pedir.</li>
            </ol>
            <p className="mt-2 text-xs text-ink-muted">O preenchimento automático de ID nas linhas digitadas à mão já funciona sem isso.</p>
          </div>
        ) : (
          <Banner>
            <strong className="block">O app funciona, mas o script de automação não foi instalado.</strong>
            {'error' in done.script ? done.script.error : null} Dá para tentar de novo em “Mais”.
          </Banner>
        )}
        <div className="flex gap-2">
          <a href={done.url} target="_blank" rel="noreferrer" className={secondary}>
            Abrir planilha <ExternalLink size={14} />
          </a>
          <button className={primary} onClick={onDone}>
            Ir para o app
          </button>
        </div>
      </Frame>
    )
  }

  return (
    <Frame>
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold tracking-tight">Qual planilha usar?</h1>
        <p className="text-sm text-ink-muted">{session ? <>Conectado como {session.email}.</> : 'Carregando…'}</p>
      </div>
      {error ? <Banner tone="error">{error}</Banner> : null}
      <div className="flex flex-col gap-2">
        <button className={primary} disabled={!session || busy !== null} onClick={() => void connect({ action: 'create' }, 'create')}>
          <FilePlus2 size={16} /> {busy === 'create' ? 'Criando e preparando a planilha…' : 'Criar planilha nova'}
        </button>
        <button className={secondary} disabled={!session?.picker || busy !== null} onClick={() => void pick()}>
          <FolderOpen size={16} /> {busy === 'pick' ? 'Preparando…' : 'Escolher uma planilha do Drive'}
        </button>
        {session && !session.picker ? (
          <p className="text-xs text-ink-muted">O seletor do Drive não está configurado (GOOGLE_PICKER_API_KEY e GOOGLE_PROJECT_NUMBER).</p>
        ) : null}
      </div>
      <p className="text-xs text-ink-muted">
        Ao escolher uma planilha existente, use a que já é do Money Manager ou uma vazia: o app cria nela as abas que faltarem.
      </p>
      <button className="inline-flex items-center gap-1.5 self-start text-xs text-ink-muted hover:text-ink" onClick={() => void logout()}>
        <LogOut size={13} /> Sair / usar outra conta
      </button>
    </Frame>
  )
}
