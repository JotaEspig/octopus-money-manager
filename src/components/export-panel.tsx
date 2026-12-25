'use client'

import { Download, FileJson } from 'lucide-react'
import { useApp } from './data-provider'
import { Banner, Panel } from './ui'

const link =
  'inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-raised px-4 py-2 text-sm font-semibold transition-colors hover:bg-surface-sunken'

/** Exportar tudo em JSON e baixar o schema/exemplo para quem quer gerar o próprio arquivo. */
export function ExportPanel() {
  const { data } = useApp()
  const issues = data?.issues.length ?? 0

  return (
    <Panel title="Exportar e formato JSON">
      <p className="mb-4 text-sm text-ink-muted">
        Baixa contas, categorias, lançamentos e recorrências num arquivo JSON, que pode ser importado em outra planilha do app.
      </p>
      <a href="/api/export" download className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:opacity-90">
        <Download size={14} /> Exportar dados (JSON)
      </a>
      {issues > 0 ? (
        <div className="mt-3">
          <Banner>{issues} linha(s) com problema na planilha não entram na exportação. Corrija-as antes.</Banner>
        </div>
      ) : null}

      <p className="mb-3 mt-5 text-sm text-ink-muted">
        Quer trazer dados de outro app? Gere um arquivo neste formato. O JSON Schema descreve cada campo; salve-o na mesma pasta do seu arquivo e editores como o VS Code
        validam enquanto você escreve.
      </p>
      <div className="flex flex-wrap gap-2">
        <a href="/api/export/schema" download className={link}>
          <FileJson size={14} /> Baixar JSON Schema
        </a>
        <a href="/api/export/example" download className={link}>
          <FileJson size={14} /> Baixar exemplo
        </a>
      </div>
    </Panel>
  )
}
