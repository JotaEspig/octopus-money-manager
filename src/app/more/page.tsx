'use client'

import { ExternalLink, Repeat } from 'lucide-react'
import { useApp } from '@/components/data-provider'
import { ExportPanel } from '@/components/export-panel'
import { ImportPanel } from '@/components/import-panel'
import { ScriptPanel } from '@/components/script-panel'
import { Banner, Money, Panel } from '@/components/ui'
import { dateBR } from '@/lib/format'

/** Mais: planilha, atualização, linhas com problema e recorrências. */
export default function MorePage() {
  const { data, accountById, setDialog } = useApp()
  if (!data) return null

  const loaded = new Date(data.loadedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

  return (
    <div className="grid grid-cols-2 items-start gap-5">
      <div className="flex flex-col gap-5">
        <Panel title="Planilha">
          <p className="mb-4 text-sm text-ink-muted">
            A planilha é a fonte de verdade: o que você edita lá aparece aqui ao atualizar, e o que você grava aqui vai para a planilha.
          </p>
          <a
            href={data.spreadsheetUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:opacity-90"
          >
            Abrir planilha <ExternalLink size={14} />
          </a>
          <p className="mt-3 text-xs text-ink-muted">
            Lida às {loaded} · {data.transactions.length} lançamentos · {data.accounts.length} contas · {data.categories.length} categorias
          </p>
        </Panel>

        {data.issues.length > 0 ? (
          <Panel title={`Linhas com problema (${data.issues.length})`}>
            <div className="flex flex-col gap-3">
              <Banner>Estas linhas não foram lidas. Corrija na planilha e use Atualizar.</Banner>
              <ul className="flex flex-col gap-2 text-sm">
                {data.issues.slice(0, 30).map((i) => (
                  <li key={`${i.sheet}:${i.row}`}>
                    <span className="font-medium">
                      {i.sheet} · linha {i.row}
                    </span>
                    <span className="block text-xs text-ink-muted">{i.messages.join('; ')}</span>
                  </li>
                ))}
              </ul>
            </div>
          </Panel>
        ) : null}

        <ScriptPanel />

        <ImportPanel />

        <ExportPanel />

        <Panel title="Atalhos de teclado">
          <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
            <dt>
              <kbd className="rounded border border-border bg-surface-sunken px-2 py-0.5 text-xs font-semibold">N</kbd>
            </dt>
            <dd className="text-ink-muted">Novo lançamento</dd>
            <dt>
              <kbd className="rounded border border-border bg-surface-sunken px-2 py-0.5 text-xs font-semibold">/</kbd>
            </dt>
            <dd className="text-ink-muted">Buscar nos lançamentos</dd>
            <dt>
              <kbd className="rounded border border-border bg-surface-sunken px-2 py-0.5 text-xs font-semibold">Esc</kbd>
            </dt>
            <dd className="text-ink-muted">Fechar o diálogo ou limpar a busca</dd>
          </dl>
        </Panel>
      </div>

      <Panel title={`Recorrências (${data.recurrences.length})`} flush>
        {data.recurrences.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-ink-muted">Nenhuma. Ao criar um lançamento, marque “Repetir todo mês”.</p>
        ) : (
          <ul className="divide-y divide-border">
            {data.recurrences.map((r) => {
              const inactive = data.inactiveRecurrenceIds.includes(r.id)
              return (
                <li key={r.id}>
                  <button
                    onClick={() => setDialog({ type: 'recurrence', recurrenceId: r.id })}
                    className={`flex w-full items-center gap-3 px-5 py-3 text-left text-sm transition-colors hover:bg-surface-sunken/60 ${inactive ? 'opacity-60' : ''}`}
                  >
                    <Repeat size={15} className="shrink-0 text-ink-muted" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">
                        {r.description || 'Sem descrição'}
                        {inactive ? <span className="ml-2 rounded bg-surface-sunken px-1.5 py-0.5 text-[10px] font-semibold text-ink-muted">Encerrada</span> : null}
                      </p>
                      <p className="truncate text-xs text-ink-muted">
                        {accountById.get(r.accountId)?.name.trim()} · {inactive ? 'sem próxima data' : `próxima em ${dateBR(r.nextDate)}`}
                        {r.endDate ? ` · termina em ${dateBR(r.endDate)}` : ''}
                      </p>
                    </div>
                    <Money cents={r.amountCents} tone={r.kind === 'income' ? 'income' : r.kind === 'expense' ? 'expense' : 'neutral'} className="font-semibold" />
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        <p className="border-t border-border px-5 py-3 text-xs text-ink-muted">Os lançamentos são gerados todo dia pelo Apps Script da planilha.</p>
      </Panel>
    </div>
  )
}
