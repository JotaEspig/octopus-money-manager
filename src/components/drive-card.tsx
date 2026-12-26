'use client'

import { CloudUpload, History, RotateCcw, Unplug } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { ApiError, api } from '@/lib/client-api'
import { Banner, cx } from './ui'

/**
 * Backup no Google Drive (opcional). Sem ele o app funciona igual, só sem cópia
 * na nuvem. Regras em `src/backup/service.ts`.
 */

interface DriveStatus {
  connected: boolean
  connectedAt: string | null
  lastBackupAt: string | null
  lastError: string | null
}

interface DriveBackup {
  id: string
  name: string
  createdTime: string
  size: number
}

interface Summary {
  exportedAt: string
  accounts: number
  transactions: number
  trades: number
  firstDate: string | null
  lastDate: string | null
}

const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
const button =
  'inline-flex items-center gap-2 rounded-xl border border-border bg-surface-raised px-3.5 py-2 text-sm font-medium transition-colors hover:bg-surface-sunken disabled:opacity-50'

function RestorePanel({ onClose }: { onClose: () => void }) {
  const [backups, setBackups] = useState<DriveBackup[] | null>(null)
  const [chosen, setChosen] = useState<DriveBackup | null>(null)
  const [summary, setSummary] = useState<Summary | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api<{ backups: DriveBackup[] }>('/api/drive/backups').then((r) => setBackups(r.backups), (e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [])

  const choose = async (b: DriveBackup) => {
    setChosen(b)
    setSummary(null)
    setError(null)
    try {
      setSummary(await api<Summary>(`/api/drive/backups?preview=${encodeURIComponent(b.id)}`))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const restore = async () => {
    if (!chosen) return
    setBusy(true)
    setError(null)
    try {
      await api('/api/drive/restore', { method: 'POST', body: JSON.stringify({ fileId: chosen.id, confirm: true }) })
      window.location.reload()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e))
      setBusy(false)
    }
  }

  return (
    <div className="mt-4 flex flex-col gap-3 rounded-xl bg-surface-sunken/60 p-4">
      <p className="text-sm font-medium">Restaurar um backup</p>
      {error ? <Banner tone="error">{error}</Banner> : null}
      {!backups ? (
        <p className="text-sm text-ink-muted">Lendo a pasta no Drive…</p>
      ) : backups.length === 0 ? (
        <p className="text-sm text-ink-muted">Nenhum backup na pasta ainda.</p>
      ) : (
        <ul className="flex max-h-56 flex-col overflow-y-auto">
          {backups.map((b) => (
            <li key={b.id}>
              <button
                type="button"
                onClick={() => void choose(b)}
                className={cx('flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-sunken', chosen?.id === b.id && 'bg-surface-sunken font-medium')}
              >
                <span>{b.createdTime ? when(b.createdTime) : b.name}</span>
                <span className="text-xs text-ink-muted">{Math.max(1, Math.round(b.size / 1024))} KB</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {chosen && summary ? (
        <Banner>
          <strong className="block">Substituir TODOS os seus dados por este backup?</strong>
          {summary.accounts} contas, {summary.transactions} lançamentos e {summary.trades} operações
          {summary.firstDate && summary.lastDate ? `, de ${summary.firstDate.split('-').reverse().join('/')} a ${summary.lastDate.split('-').reverse().join('/')}` : ''}. Uma cópia
          do banco atual fica guardada em data/restauracoes/ antes.
        </Banner>
      ) : null}
      <div className="flex gap-2">
        <button type="button" className={cx(button, 'border-negative/40 text-negative')} disabled={!summary || busy} onClick={() => void restore()}>
          <RotateCcw size={15} /> {busy ? 'Restaurando…' : 'Restaurar este backup'}
        </button>
        <button type="button" className={button} onClick={onClose}>
          Cancelar
        </button>
      </div>
    </div>
  )
}

export function DriveCard() {
  const [status, setStatus] = useState<DriveStatus | null>(null)
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [restoring, setRestoring] = useState(false)

  const load = useCallback(async () => {
    try {
      setStatus(await api<DriveStatus>('/api/drive'))
    } catch {
      setStatus(null)
    }
  }, [])

  useEffect(() => {
    void load()
    // Volta do "Conectar Google Drive".
    const url = new URL(window.location.href)
    const ok = url.searchParams.get('drive')
    const err = url.searchParams.get('drive_error')
    if (ok || err) {
      setNotice(err ? { tone: 'error', text: err } : { tone: 'ok', text: 'Google Drive conectado e primeiro backup feito.' })
      url.searchParams.delete('drive')
      url.searchParams.delete('drive_error')
      window.history.replaceState(null, '', url)
    }
  }, [load])

  const backupNow = async () => {
    setBusy(true)
    setNotice(null)
    try {
      await api('/api/drive/backup', { method: 'POST' })
      setNotice({ tone: 'ok', text: 'Backup feito.' })
    } catch (e) {
      setNotice({ tone: 'error', text: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
      void load()
    }
  }

  const disconnect = async () => {
    if (!window.confirm('Parar os backups automáticos? Os arquivos que já estão no Drive continuam lá.')) return
    await api('/api/drive', { method: 'DELETE' })
    setRestoring(false)
    void load()
  }

  if (!status) return null

  return (
    <section className="rounded-2xl border border-border bg-surface-raised p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent">
            <CloudUpload size={20} />
          </span>
          <div>
            <h2 className="font-semibold">Backup no Google Drive</h2>
            <p className="text-sm text-ink-muted">
              {status.connected
                ? status.lastBackupAt
                  ? `Último backup em ${when(status.lastBackupAt)}. Automático ao entrar no app e toda semana.`
                  : 'Conectado. O primeiro backup ainda não terminou.'
                : 'Opcional. Guarda uma cópia dos seus dados numa pasta do seu Drive, ao entrar no app e toda semana. O app só vê os arquivos que ele mesmo criar.'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {status.connected ? (
            <>
              <button type="button" className={button} disabled={busy} onClick={() => void backupNow()}>
                <CloudUpload size={15} /> {busy ? 'Fazendo backup…' : 'Fazer backup agora'}
              </button>
              <button type="button" className={button} onClick={() => setRestoring((r) => !r)}>
                <History size={15} /> Restaurar
              </button>
              <button type="button" className={cx(button, 'text-ink-muted')} onClick={() => void disconnect()}>
                <Unplug size={15} /> Desconectar
              </button>
            </>
          ) : (
            <a href="/api/drive/connect" className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:opacity-90">
              <CloudUpload size={15} /> Conectar Google Drive
            </a>
          )}
        </div>
      </div>
      {notice ? (
        <div className="mt-4">
          <Banner tone={notice.tone === 'error' ? 'error' : 'warning'}>{notice.text}</Banner>
        </div>
      ) : null}
      {status.connected && status.lastError ? (
        <div className="mt-4">
          <Banner tone="error">
            <strong className="block">O último backup falhou.</strong>
            {status.lastError}
          </Banner>
        </div>
      ) : null}
      {restoring ? <RestorePanel onClose={() => setRestoring(false)} /> : null}
    </section>
  )
}
