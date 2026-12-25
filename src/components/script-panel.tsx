'use client'

import { ExternalLink } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { ApiError, api } from '@/lib/client-api'
import { Banner, Panel } from './ui'

interface ScriptReport {
  status: 'created' | 'updated' | 'current'
  editorUrl: string
}

const MESSAGE: Record<ScriptReport['status'], string> = {
  created: 'Script instalado na planilha.',
  updated: 'Script atualizado para a versão do app.',
  current: 'O script da planilha já está na versão do app.',
}

const FINANCE_DESCRIPTION = (
  <>
    O script roda dentro da planilha: preenche o ID das linhas digitadas à mão e gera as recorrências todo dia, mesmo com o app fechado. Para o gatilho
    diário, abra a planilha e use <strong className="font-medium text-ink">Money Manager → Instalar gatilho diário</strong> uma vez.
  </>
)

/**
 * Instala/atualiza o Apps Script vinculado à planilha (o app envia o `Code.gs`).
 * Por padrão é o de finanças; investimentos passa a própria rota e o texto.
 */
export function ScriptPanel({
  endpoint = '/api/spreadsheet/script',
  description = FINANCE_DESCRIPTION,
  confirmMessage,
  warning,
}: {
  endpoint?: string
  description?: ReactNode
  /** Pergunta antes de instalar (ex.: há um script colado à mão que precisa sair antes). */
  confirmMessage?: string
  warning?: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ScriptReport | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = async () => {
    if (confirmMessage && !window.confirm(confirmMessage)) return
    setBusy(true)
    setError(null)
    try {
      setResult(await api<ScriptReport>(endpoint, { method: 'POST' }))
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel title="Automação (Apps Script)">
      <p className="mb-4 text-sm text-ink-muted">{description}</p>
      <div className="flex flex-col gap-3">
        {warning ? <Banner>{warning}</Banner> : null}
        <button
          onClick={() => void run()}
          disabled={busy}
          className="self-start rounded-xl border border-border bg-surface-raised px-4 py-2 text-sm font-semibold transition-colors hover:bg-surface-sunken disabled:opacity-50"
        >
          {busy ? 'Conferindo…' : 'Instalar ou atualizar o script'}
        </button>
        {error ? <Banner tone="error">{error}</Banner> : null}
        {result ? (
          <p className="text-sm">
            {MESSAGE[result.status]}{' '}
            <a href={result.editorUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">
              Ver no editor <ExternalLink size={12} />
            </a>
          </p>
        ) : null}
      </div>
    </Panel>
  )
}
