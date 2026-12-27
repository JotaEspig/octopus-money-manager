'use client'

import { ChevronLeft, ChevronRight, TriangleAlert, X } from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { addMonths } from '@/lib/dates'
import { formatMoney } from '@/lib/money'
import { monthTitle } from '@/lib/format'

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

/** ‹ Dezembro de 2026 › — o título volta para o mês atual. */
export function MonthNav({ month, current, onChange }: { month: string; current: string; onChange: (m: string) => void }) {
  const step = (n: number) => onChange(addMonths(`${month}-01`, n).slice(0, 7))
  return (
    <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-surface-raised p-1">
      <button type="button" aria-label="Mês anterior" className="rounded-lg p-1.5 text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink" onClick={() => step(-1)}>
        <ChevronLeft size={18} />
      </button>
      <button
        type="button"
        className="min-w-44 rounded-lg px-2 py-1 text-sm font-semibold transition-colors hover:bg-surface-sunken"
        title={month === current ? undefined : 'Voltar para o mês atual'}
        onClick={() => onChange(current)}
      >
        {monthTitle(month)}
      </button>
      <button type="button" aria-label="Próximo mês" className="rounded-lg p-1.5 text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink" onClick={() => step(1)}>
        <ChevronRight size={18} />
      </button>
    </div>
  )
}

type Tone = 'income' | 'expense' | 'neutral' | 'auto'

/** Valor em reais colorido. `auto` colore pelo sinal (positivo verde, negativo vermelho). */
export function Money({
  cents,
  tone = 'neutral',
  className,
  signed = false,
  currency = 'BRL',
}: {
  cents: number
  tone?: Tone
  className?: string
  signed?: boolean
  /** Moeda do valor (a da conta). Padrão real. */
  currency?: string
}) {
  const resolved = tone === 'auto' ? (cents > 0 ? 'income' : cents < 0 ? 'expense' : 'neutral') : tone
  const color = resolved === 'income' ? 'text-positive' : resolved === 'expense' ? 'text-negative' : 'text-ink'
  const text = signed || tone === 'auto' ? formatMoney(cents, currency) : formatMoney(Math.abs(cents), currency)
  return <span className={cx('tabular whitespace-nowrap', color, className)}>{text}</span>
}

/** Número em destaque com rótulo — o resumo do topo das telas. */
export function StatCard({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface-raised px-5 py-4">
      <p className="text-xs font-medium text-ink-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight">{children}</p>
      {hint ? <p className="mt-0.5 text-xs text-ink-muted">{hint}</p> : null}
    </div>
  )
}

export function Panel({ title, action, children, className, flush = false }: { title?: string; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={cx('overflow-hidden rounded-2xl border border-border bg-surface-raised', className)}>
      {title ? (
        <header className="flex items-center justify-between px-5 pt-4">
          <h2 className="text-sm font-semibold text-ink-muted">{title}</h2>
          {action}
        </header>
      ) : null}
      <div className={flush ? 'pt-3' : 'p-5'}>{children}</div>
    </section>
  )
}

export function Banner({ tone = 'warning', children }: { tone?: 'warning' | 'error'; children: ReactNode }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cx(
        'flex items-start gap-2 rounded-xl border px-3 py-2.5 text-sm',
        tone === 'error' ? 'border-negative/40 text-negative' : 'border-warning/40 text-warning',
      )}
    >
      <TriangleAlert size={16} className="mt-0.5 shrink-0" />
      <div>{children}</div>
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-4 py-12 text-center text-sm text-ink-muted">{children}</p>
}

/** Atalho de teclado desenhado como tecla. */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-border bg-surface-sunken px-1.5 py-0.5 font-sans text-[10px] font-semibold text-ink-muted">{children}</kbd>
}

/** Rótulo + controle + erro do campo. */
export function Field({ label, error, children, className }: { label: string; error?: string | undefined; children: ReactNode; className?: string }) {
  return (
    <label className={cx('flex flex-col gap-1', className)}>
      <span className="text-xs font-medium text-ink-muted">{label}</span>
      {children}
      {error ? <span className="text-xs text-negative">{error}</span> : null}
    </label>
  )
}

/**
 * Erros por campo de um formulário que SOMEM quando a pessoa mexe no campo.
 *
 * Ponha `onChange={clearOnChange}` no `<form>` e `name="<campo>"` em cada
 * controle: o evento de mudança sobe até o form e apaga o erro daquele campo
 * (e dos campos de `related`, para regras que envolvem dois campos — ex.: mudar
 * a origem resolve "origem e destino são a mesma conta" no destino).
 * `related` deve ser uma constante fora do componente.
 */
export function useFieldErrors(related: Readonly<Record<string, readonly string[]>> = NO_RELATED) {
  const [errors, setErrors] = useState<Record<string, string>>({})
  const clearOnChange = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      const name = (e.target as { name?: unknown }).name
      if (typeof name !== 'string' || !name) return
      const keys = [name, ...(related[name] ?? [])]
      setErrors((prev) => (keys.some((k) => k in prev) ? Object.fromEntries(Object.entries(prev).filter(([k]) => !keys.includes(k))) : prev))
    },
    [related],
  )
  return { errors, setErrors, clearOnChange }
}
const NO_RELATED: Readonly<Record<string, readonly string[]>> = {}

export const inputClass =
  'w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none transition-colors hover:border-ink-muted/50 focus:border-accent focus:ring-2 focus:ring-accent/20'

/** Diálogo centralizado. Esc e clique fora fecham. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <button aria-label="Fechar" tabIndex={-1} className="absolute inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-surface-raised shadow-2xl ring-1 ring-border">
        <header className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <h2 className="text-base font-semibold">{title}</h2>
          <button aria-label="Fechar" className="rounded-lg p-1.5 text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div className="overflow-y-auto">{children}</div>
      </div>
    </div>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  className,
}: {
  value: T
  options: { value: T; label: string; tone?: 'income' | 'expense' }[]
  onChange: (value: T) => void
  className?: string
}) {
  return (
    <div className={cx('grid auto-cols-fr grid-flow-col rounded-xl bg-surface-sunken p-1', className)} role="tablist">
      {options.map((o) => {
        const active = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cx(
              'rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
              active ? 'bg-surface-raised shadow-sm' : 'text-ink-muted hover:text-ink',
              active && o.tone === 'income' && 'text-positive',
              active && o.tone === 'expense' && 'text-negative',
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

/** ‹ 2026 › — o título volta para o ano atual. */
export function YearNav({ year, currentYear, onChange }: { year: number; currentYear: number; onChange: (year: number) => void }) {
  return (
    <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-surface-raised p-1">
      <button type="button" aria-label="Ano anterior" className="rounded-lg p-1.5 text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink" onClick={() => onChange(year - 1)}>
        <ChevronLeft size={18} />
      </button>
      <button
        type="button"
        className="min-w-44 rounded-lg px-2 py-1 text-sm font-semibold transition-colors hover:bg-surface-sunken"
        title={year === currentYear ? undefined : 'Voltar para o ano atual'}
        onClick={() => onChange(currentYear)}
      >
        {year}
      </button>
      <button type="button" aria-label="Próximo ano" className="rounded-lg p-1.5 text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink" onClick={() => onChange(year + 1)}>
        <ChevronRight size={18} />
      </button>
    </div>
  )
}
