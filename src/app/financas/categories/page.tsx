'use client'

import { Pencil, Plus } from 'lucide-react'
import { useMemo } from 'react'
import { useApp } from '@/components/data-provider'
import { Empty, Panel } from '@/components/ui'
import type { Category } from '@/domain/types'

/** Categorias: árvore de despesas e de receitas, com criar, editar, mover e arquivar. */
export default function CategoriesPage() {
  const { data, setDialog } = useApp()

  const usage = useMemo(() => {
    const counts = new Map<string, number>()
    for (const t of data?.transactions ?? []) if (t.categoryId) counts.set(t.categoryId, (counts.get(t.categoryId) ?? 0) + 1)
    return counts
  }, [data?.transactions])

  if (!data) return null
  const archived = new Set(data.archivedCategoryIds)

  const tree = (type: Category['type']) =>
    data.categories
      .filter((c) => c.type === type && c.parentId === null)
      .map((top) => ({
        top,
        children: data.categories.filter((c) => c.parentId === top.id),
        total: (usage.get(top.id) ?? 0) + data.categories.filter((c) => c.parentId === top.id).reduce((s, c) => s + (usage.get(c.id) ?? 0), 0),
      }))

  const column = (type: Category['type'], title: string) => {
    const rows = tree(type)
    return (
      <Panel
        title={title}
        flush
        action={
          <button
            onClick={() => setDialog({ type: 'category', kind: type })}
            className="mr-5 flex items-center gap-1 rounded-lg bg-surface-sunken px-2.5 py-1 text-xs font-semibold hover:opacity-80"
          >
            <Plus size={13} /> Nova
          </button>
        }
      >
        {rows.length === 0 ? (
          <Empty>Nenhuma categoria.</Empty>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map(({ top, children, total }) => (
              <li key={top.id} className={archived.has(top.id) ? 'opacity-55' : ''}>
                <div className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                  <span className="min-w-0 truncate font-medium">
                    {top.name}
                    {archived.has(top.id) ? <span className="ml-2 rounded bg-surface-sunken px-1.5 py-0.5 text-[10px] font-semibold text-ink-muted">Arquivada</span> : null}
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <span className="tabular mr-2 text-xs text-ink-muted">{total} lanç.</span>
                    <button
                      aria-label={`Nova subcategoria de ${top.name}`}
                      title="Nova subcategoria"
                      onClick={() => setDialog({ type: 'category', parentId: top.id })}
                      className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-sunken hover:text-ink"
                    >
                      <Plus size={14} />
                    </button>
                    <button
                      aria-label={`Editar ${top.name}`}
                      title="Editar"
                      onClick={() => setDialog({ type: 'category', categoryId: top.id })}
                      className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-sunken hover:text-ink"
                    >
                      <Pencil size={14} />
                    </button>
                  </span>
                </div>
                {children.length > 0 ? (
                  <ul className="mb-2 ml-8 border-l border-border pl-3">
                    {children.map((c) => (
                      <li key={c.id} className={`flex items-center justify-between gap-3 py-1 pr-4 text-sm text-ink-muted ${archived.has(c.id) ? 'opacity-55' : ''}`}>
                        <span className="min-w-0 truncate">
                          {c.name}
                          {archived.has(c.id) ? <span className="ml-2 rounded bg-surface-sunken px-1.5 py-0.5 text-[10px] font-semibold">Arquivada</span> : null}
                        </span>
                        <span className="flex shrink-0 items-center gap-1">
                          <span className="tabular mr-2 text-xs">{usage.get(c.id) ?? 0} lanç.</span>
                          <button
                            aria-label={`Editar ${c.name}`}
                            title="Editar"
                            onClick={() => setDialog({ type: 'category', categoryId: c.id })}
                            className="rounded-lg p-1.5 hover:bg-surface-sunken hover:text-ink"
                          >
                            <Pencil size={13} />
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-lg font-semibold">Categorias</h1>
      <div className="grid grid-cols-2 items-start gap-5">
        {column('expense', 'Despesas')}
        {column('income', 'Receitas')}
      </div>
    </div>
  )
}
