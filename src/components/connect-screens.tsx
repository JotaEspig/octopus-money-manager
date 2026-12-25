'use client'

import { Check, ExternalLink, FilePlus2, FolderOpen, LogOut } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ApiError, api } from '@/lib/client-api'
import { MODULES, MODULE_LABELS, type Module, type Spreadsheets } from '@/lib/modules'
import { pickSpreadsheet } from './picker'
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
        <h1 className="text-xl font-semibold tracking-tight">Seu dinheiro em planilhas suas</h1>
        <p className="text-sm text-ink-muted">
          Entre com a conta Google. Finanças e investimentos ficam em duas planilhas do <strong className="font-medium text-ink">seu</strong> Google Drive, que você também pode editar à mão.
        </p>
      </div>
      {authError ? <Banner tone="error">{authError}</Banner> : null}
      <a href="/api/auth/login" className={secondaryButton}>
        <GoogleMark /> Entrar com o Google
      </a>
      <p className="text-xs text-ink-muted">
        O app só pede acesso às planilhas que ele criar ou que você escolher, e permissão para instalar o script de automação dentro delas.
      </p>
    </Frame>
  )
}

export interface SessionInfo {
  email: string
  spreadsheets: Spreadsheets
  picker: { apiKey: string; appId: string } | null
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

interface ConnectReport {
  spreadsheetId: string
  title: string
  url: string
  installed: boolean
  script: { status: string; scriptId: string; editorUrl: string } | { error: string } | { skipped: string }
}

export async function logout(): Promise<void> {
  await api<void>('/api/auth/logout', { method: 'POST' }).catch(() => undefined)
  window.location.href = '/'
}

/** Desliga a planilha de um módulo, sem sair da conta. */
export async function disconnect(module: Module): Promise<void> {
  await api<void>(`/api/spreadsheet?module=${module}`, { method: 'DELETE' })
}

const DESCRIPTION: Record<Module, string> = {
  finance: 'Contas, cartões e lançamentos do dia a dia.',
  investments: 'Operações da carteira: ações, FIIs, exterior e renda fixa.',
}

/** O passo manual, uma vez só, para o gatilho diário de cada script. */
const TRIGGER_STEP: Record<Module, { menu: string; item: string; why: string }> = {
  finance: { menu: 'Money Manager', item: 'Instalar gatilho diário', why: 'gera as recorrências todo dia' },
  investments: { menu: 'Carteira', item: 'Ativar atualização diária', why: 'atualiza CDI, renda fixa e o histórico do patrimônio' },
}

function ScriptOutcome({ module, report }: { module: Module; report: ConnectReport }) {
  if ('skipped' in report.script) return <Banner>{report.script.skipped}</Banner>
  if ('error' in report.script) {
    return (
      <Banner>
        <strong className="block">A planilha funciona, mas o script de automação não foi instalado.</strong>
        {report.script.error} Dá para tentar de novo depois, dentro do módulo.
      </Banner>
    )
  }
  const step = TRIGGER_STEP[module]
  return (
    <p className="text-xs text-ink-muted">
      Último passo, uma vez só: abra a planilha e clique em <strong className="text-ink">{step.menu} → {step.item}</strong> (o script {step.why}).
    </p>
  )
}

/**
 * Criar ou escolher a planilha de UM módulo. Mostra o resultado no lugar dos
 * botões; `onConnected` avisa quem está em volta (para reler a sessão).
 */
export function ModuleConnect({ module, session, onConnected, compact = false }: { module: Module; session: SessionInfo; onConnected: () => void; compact?: boolean }) {
  const [busy, setBusy] = useState<'create' | 'pick' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<ConnectReport | null>(null)
  const connectedId = session.spreadsheets[module]

  const connect = async (body: object) => {
    setError(null)
    try {
      const report = await api<ConnectReport>('/api/spreadsheet', { method: 'POST', body: JSON.stringify({ ...body, module }) })
      setDone(report)
      onConnected()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e))
    }
  }

  const create = async () => {
    setBusy('create')
    await connect({ action: 'create' })
    setBusy(null)
  }

  const pick = async () => {
    if (!session.picker) return
    setBusy('pick')
    setError(null)
    try {
      const { accessToken } = await api<{ accessToken: string }>('/api/session/token')
      const chosen = await pickSpreadsheet(session.picker, accessToken)
      if (chosen) await connect({ action: 'select', id: chosen.id })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className={cx('flex flex-col gap-3', compact ? '' : 'rounded-2xl border border-border p-5')}>
      {compact ? null : (
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold">{MODULE_LABELS[module]}</h2>
            <p className="text-sm text-ink-muted">{DESCRIPTION[module]}</p>
          </div>
          {connectedId ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface-sunken px-2.5 py-1 text-xs font-medium text-positive">
              <Check size={13} /> Pronta
            </span>
          ) : null}
        </div>
      )}

      {done ? (
        <>
          <p className="text-sm">
            “{done.title}” {done.installed ? 'foi preparada com as abas do app.' : 'já tinha as abas do app.'}{' '}
            <a href={done.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">
              Abrir <ExternalLink size={12} />
            </a>
          </p>
          <ScriptOutcome module={module} report={done} />
        </>
      ) : connectedId ? (
        <p className="text-sm text-ink-muted">
          Ligada a uma planilha.{' '}
          <a href={`https://docs.google.com/spreadsheets/d/${connectedId}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">
            Abrir <ExternalLink size={12} />
          </a>
        </p>
      ) : (
        <>
          {error ? <Banner tone="error">{error}</Banner> : null}
          <div className={cx('flex flex-col gap-2', compact ? 'sm:flex-row' : '')}>
            <button className={primaryButton} disabled={busy !== null} onClick={() => void create()}>
              <FilePlus2 size={16} /> {busy === 'create' ? 'Criando e preparando…' : 'Criar planilha nova'}
            </button>
            <button className={secondaryButton} disabled={!session.picker || busy !== null} onClick={() => void pick()}>
              <FolderOpen size={16} /> {busy === 'pick' ? 'Preparando…' : 'Escolher do Drive'}
            </button>
          </div>
          {!session.picker ? (
            <p className="text-xs text-ink-muted">O seletor do Drive não está configurado (GOOGLE_PICKER_API_KEY e GOOGLE_PROJECT_NUMBER).</p>
          ) : (
            <p className="text-xs text-ink-muted">Ao escolher uma existente, use a que já é deste módulo ou uma vazia: o app cria nela as abas que faltarem.</p>
          )}
        </>
      )}
    </section>
  )
}

/**
 * Configuração das DUAS planilhas, logo depois do login. Dá para continuar com
 * uma só e configurar a outra depois — o módulo sem planilha pede quando abrir.
 */
export function SetupScreen({ session, onChanged, onContinue }: { session: SessionInfo; onChanged: () => void; onContinue: () => void }) {
  const ready = MODULES.filter((m) => session.spreadsheets[m])
  return (
    <Frame wide>
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold tracking-tight">Configure suas planilhas</h1>
        <p className="text-sm text-ink-muted">
          Conectado como {session.email}. Cada área do app guarda os dados numa planilha própria: crie uma nova ou escolha uma que você já usa.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {MODULES.map((module) => (
          <ModuleConnect key={module} module={module} session={session} onConnected={onChanged} />
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button className="inline-flex items-center gap-1.5 text-xs text-ink-muted hover:text-ink" onClick={() => void logout()}>
          <LogOut size={13} /> Sair / usar outra conta
        </button>
        <div className="flex items-center gap-3">
          {ready.length === 1 ? <span className="text-xs text-ink-muted">Dá para configurar a outra depois.</span> : null}
          <button className={primaryButton} disabled={ready.length === 0} onClick={onContinue}>
            Continuar
          </button>
        </div>
      </div>
    </Frame>
  )
}

/** Dentro de um módulo cuja planilha ainda não foi escolhida. */
export function SpreadsheetScreen({ module, onDone }: { module: Module; onDone: () => void }) {
  const [state, reload] = useSession()
  if (state.status === 'login') return <LoginScreen />
  return (
    <Frame>
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold tracking-tight">Planilha de {MODULE_LABELS[module]}</h1>
        <p className="text-sm text-ink-muted">{state.status === 'ready' ? <>Conectado como {state.session.email}. {DESCRIPTION[module]}</> : 'Carregando…'}</p>
      </div>
      {state.status === 'error' ? <Banner tone="error">{state.message}</Banner> : null}
      {state.status === 'ready' ? (
        <>
          <ModuleConnect module={module} session={state.session} onConnected={() => void reload()} compact />
          {state.session.spreadsheets[module] ? (
            <button className={primaryButton} onClick={onDone}>
              Ir para {MODULE_LABELS[module]}
            </button>
          ) : null}
        </>
      ) : null}
      <a href="/" className="inline-flex items-center gap-1.5 self-start text-xs text-ink-muted hover:text-ink">
        ← Voltar ao início
      </a>
    </Frame>
  )
}
