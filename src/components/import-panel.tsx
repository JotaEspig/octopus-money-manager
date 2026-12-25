'use client'

import { FileUp } from 'lucide-react'
import { useRef, useState } from 'react'
import { ApiError, api } from '@/lib/client-api'
import type { ImportReport } from '@/sheets/import'
import { useApp } from './data-provider'
import { Banner, Panel } from './ui'

interface Outcome {
  report: ImportReport
  warnings: string[]
  dryRun: boolean
}

const LABELS: [keyof Pick<ImportReport, 'accounts' | 'categories' | 'transactions' | 'recurrences'>, string][] = [
  ['transactions', 'lançamentos'],
  ['accounts', 'contas'],
  ['categories', 'categorias'],
  ['recurrences', 'recorrências'],
]

/** Importar backup `.mmbak` do celular ou JSON do formato de troca: simula primeiro, importa só depois de confirmar. */
export function ImportPanel() {
  const { reload } = useApp()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<Outcome | null>(null)
  const [done, setDone] = useState<Outcome | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [problems, setProblems] = useState<string[]>([])
  const [busy, setBusy] = useState(false)

  const send = (f: File, dryRun: boolean) =>
    api<Outcome>(`/api/import${dryRun ? '?dryRun=1' : ''}`, { method: 'POST', body: f, headers: { 'Content-Type': 'application/octet-stream' } })

  async function pick(f: File | null) {
    setFile(f)
    setPreview(null)
    setDone(null)
    setError(null)
    setProblems([])
    if (!f) return
    setBusy(true)
    try {
      setPreview(await send(f, true))
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e))
      setProblems(e instanceof ApiError ? e.problems : [])
    } finally {
      setBusy(false)
    }
  }

  async function confirm() {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      setDone(await send(file, false))
      setPreview(null)
      setFile(null)
      if (input.current) input.current.value = ''
      await reload(true)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const added = preview ? LABELS.reduce((n, [k]) => n + preview.report[k].added, 0) : 0

  return (
    <Panel title="Importar">
      <p className="mb-4 text-sm text-ink-muted">
        Escolha um backup <code className="rounded bg-surface-sunken px-1">.mmbak</code> do Money Manager do celular ou um arquivo <code className="rounded bg-surface-sunken px-1">.json</code> exportado daqui (ou gerado no formato de troca). Só é <strong>acrescentado</strong> o que ainda não está na planilha; o que já existe (mesmo ID) não é alterado, então suas edições ficam.
      </p>

      <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-border px-4 py-3 text-sm font-medium hover:bg-surface-sunken/60">
        <FileUp size={16} className="text-ink-muted" />
        <span className="min-w-0 truncate">{file ? file.name : 'Escolher arquivo .mmbak ou .json…'}</span>
        <input ref={input} type="file" accept=".mmbak,.json,application/json" className="sr-only" onChange={(e) => void pick(e.target.files?.[0] ?? null)} />
      </label>

      {busy ? <p className="mt-3 text-sm text-ink-muted" role="status">{preview ? 'Importando…' : 'Lendo e conferindo o arquivo…'}</p> : null}
      {error ? (
        <div className="mt-3">
          <Banner tone="error">
            {problems.length > 0 ? (
              <>
                <strong className="block">O arquivo foi recusado; nada foi gravado.</strong>
                <ul className="mt-1 max-h-48 list-disc overflow-auto pl-4 text-xs">
                  {problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </>
            ) : (
              error
            )}
          </Banner>
        </div>
      ) : null}

      {preview ? (
        <div className="mt-4 flex flex-col gap-3">
          <ul className="grid grid-cols-2 gap-2 text-sm">
            {LABELS.map(([k, label]) => (
              <li key={k} className="rounded-xl bg-surface-sunken px-3.5 py-2.5">
                <span className="tabular text-lg font-semibold">{preview.report[k].added}</span> <span className="text-ink-muted">novos {label}</span>
                <span className="block text-xs text-ink-muted">{preview.report[k].alreadyThere} já estavam na planilha</span>
              </li>
            ))}
          </ul>
          {preview.warnings.length > 0 ? (
            <Banner>
              {preview.warnings.length} aviso(s) do backup: {preview.warnings.slice(0, 3).join('; ')}
              {preview.warnings.length > 3 ? '…' : ''}
            </Banner>
          ) : null}
          {added === 0 ? (
            <p className="text-sm text-ink-muted">Nada novo: a planilha já tem tudo o que este arquivo contém.</p>
          ) : (
            <button onClick={() => void confirm()} disabled={busy} className="self-start rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink hover:opacity-90 disabled:opacity-60">
              Importar {added} item(ns) novo(s)
            </button>
          )}
        </div>
      ) : null}

      {done ? (
        <div className="mt-4">
          <Banner>
            Importação concluída: {LABELS.map(([k, label]) => `${done.report[k].added} ${label}`).join(', ')}. A tela já foi atualizada.
          </Banner>
        </div>
      ) : null}
    </Panel>
  )
}
