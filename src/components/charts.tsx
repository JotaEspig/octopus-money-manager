'use client'

import { useId } from 'react'
import { formatBRL } from '@/lib/money'
import { monthShort } from '@/lib/format'
import { cx } from './ui'

/**
 * Gráficos em SVG puro — sem biblioteca. São poucos, simples e dependem só de
 * números que já vêm calculados em `src/domain/reports.ts`.
 */

/** Paleta categórica: tons bem separados, legíveis nos dois temas. */
export const CATEGORY_COLORS = [
  'oklch(66% 0.17 25)',
  'oklch(72% 0.15 75)',
  'oklch(66% 0.14 150)',
  'oklch(64% 0.12 200)',
  'oklch(62% 0.15 255)',
  'oklch(62% 0.17 305)',
  'oklch(68% 0.16 350)',
  'oklch(58% 0.04 250)',
]
const colorOf = (i: number) => CATEGORY_COLORS[i % CATEGORY_COLORS.length]

export function Donut({ slices, size = 180, centerLabel = 'Total' }: { slices: { label: string; cents: number }[]; size?: number; centerLabel?: string }) {
  const total = slices.reduce((s, x) => s + x.cents, 0)
  const r = size / 2 - 14
  const c = 2 * Math.PI * r
  let offset = 0
  return (
    <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label="Distribuição por categoria" className="shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-surface-sunken)" strokeWidth={22} />
      {total > 0
        ? slices.map((s, i) => {
            const len = (s.cents / total) * c
            const el = (
              <circle
                key={s.label}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={colorOf(i)}
                strokeWidth={22}
                strokeDasharray={`${Math.max(len - 1.5, 0)} ${c}`}
                strokeDashoffset={-offset}
                transform={`rotate(-90 ${size / 2} ${size / 2})`}
              >
                <title>{`${s.label}: ${formatBRL(s.cents)}`}</title>
              </circle>
            )
            offset += len
            return el
          })
        : null}
      <text x="50%" y="48%" textAnchor="middle" className="fill-ink-muted text-[11px]">
        {centerLabel}
      </text>
      <text x="50%" y="58%" textAnchor="middle" className="tabular fill-ink text-[14px] font-semibold">
        {formatBRL(total)}
      </text>
    </svg>
  )
}

export const colorForIndex = colorOf

export function MonthlyBars({ points }: { points: { month: string; incomeCents: number; expenseCents: number }[] }) {
  const W = 640
  const H = 200
  const pad = { l: 8, r: 8, t: 10, b: 26 }
  const max = Math.max(1, ...points.flatMap((p) => [p.incomeCents, p.expenseCents]))
  const slot = (W - pad.l - pad.r) / Math.max(points.length, 1)
  const bar = Math.min(18, slot / 2.6)
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Receitas e despesas por mês">
      <line x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} stroke="var(--color-border)" />
      {points.map((p, i) => {
        const cx0 = pad.l + slot * i + slot / 2
        return (
          <g key={p.month}>
            <rect x={cx0 - bar - 1} y={y(p.incomeCents)} width={bar} height={Math.max(y(0) - y(p.incomeCents), 0)} rx={3} fill="var(--color-positive)">
              <title>{`${monthShort(p.month)} — receitas ${formatBRL(p.incomeCents)}`}</title>
            </rect>
            <rect x={cx0 + 1} y={y(p.expenseCents)} width={bar} height={Math.max(y(0) - y(p.expenseCents), 0)} rx={3} fill="var(--color-negative)">
              <title>{`${monthShort(p.month)} — despesas ${formatBRL(p.expenseCents)}`}</title>
            </rect>
            {i % Math.ceil(points.length / 8) === 0 || i === points.length - 1 ? (
              <text x={cx0} y={H - 8} textAnchor="middle" className="fill-ink-muted text-[11px]">
                {monthShort(p.month)}
              </text>
            ) : null}
          </g>
        )
      })}
    </svg>
  )
}

export function LineChart({ points }: { points: { month: string; cents: number | null }[] }) {
  const gradient = useId()
  const W = 640
  const H = 190
  const pad = { l: 8, r: 8, t: 12, b: 26 }
  const known = points.filter((p): p is { month: string; cents: number } => p.cents !== null)
  if (known.length < 2) return <p className="py-6 text-center text-sm text-ink-muted">Ainda não há histórico suficiente.</p>
  const min = Math.min(0, ...known.map((p) => p.cents))
  const max = Math.max(1, ...known.map((p) => p.cents))
  const span = max - min || 1
  const x = (i: number) => pad.l + ((W - pad.l - pad.r) * i) / Math.max(points.length - 1, 1)
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - (v - min) / span)
  const coords = points.flatMap((p, i) => (p.cents === null ? [] : [[x(i), y(p.cents)] as const]))
  const path = coords.map(([px, py], i) => `${i === 0 ? 'M' : 'L'}${px.toFixed(1)} ${py.toFixed(1)}`).join(' ')
  const area = `${path} L${coords[coords.length - 1]![0].toFixed(1)} ${y(min).toFixed(1)} L${coords[0]![0].toFixed(1)} ${y(min).toFixed(1)} Z`
  const last = known[known.length - 1]!
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Evolução do patrimônio líquido">
      <defs>
        <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <line x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} stroke="var(--color-border)" strokeDasharray="3 4" />
      <path d={area} fill={`url(#${gradient})`} />
      <path d={path} fill="none" stroke="var(--color-accent)" strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" />
      {coords.map(([px, py], i) => (
        <circle key={i} cx={px} cy={py} r={i === coords.length - 1 ? 4 : 2} fill="var(--color-accent)" />
      ))}
      {points.map((p, i) =>
        i % Math.ceil(points.length / 7) === 0 || i === points.length - 1 ? (
          // Nas pontas o rótulo se alinha para dentro: centralizado, o primeiro e o último seriam cortados.
          <text key={p.month} x={x(i)} y={H - 8} textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'} className="fill-ink-muted text-[11px]">
            {monthShort(p.month)}
          </text>
        ) : null,
      )}
      <text x={W - pad.r} y={y(last.cents) - 9} textAnchor="end" className="tabular fill-ink text-[12px] font-semibold">
        {formatBRL(last.cents)}
      </text>
    </svg>
  )
}

export interface Series {
  label: string
  color: string
  points: (number | null)[]
  /** Linha principal: mais grossa e com o valor final escrito. */
  emphasis?: boolean
}

/**
 * Várias séries mensais no mesmo eixo (ex.: patrimônio total, finanças,
 * carteira). Mês sem valor (`null`) interrompe a linha — não se liga um ponto
 * conhecido a outro por cima de um buraco.
 */
export function MultiLineChart({
  months,
  series,
  width = 1100,
  height = 260,
  labelOf = monthShort,
  format = formatBRL,
  sensitive = true,
  baseline = 'zero',
}: {
  /** Um rótulo por ponto (`AAAA-MM` por padrão; datas com `labelOf` próprio). */
  months: string[]
  series: Series[]
  width?: number
  height?: number
  labelOf?: (key: string) => string
  /** Formata o valor do ponto (centavos → R$ por padrão). */
  format?: (value: number) => string
  /** Valor em dinheiro: some no modo "ocultar valores" (classe `money`). */
  sensitive?: boolean
  /** `auto`: o eixo segue a faixa dos dados (diferença entre linhas próximas fica visível). */
  baseline?: 'zero' | 'auto'
}) {
  // A proporção do viewBox decide o tamanho do texto: largo, para painéis de largura inteira.
  const W = width
  const H = height
  const pad = { l: 8, r: 8, t: 22, b: 26 }
  const known = series.flatMap((s) => s.points.filter((v): v is number => v !== null))
  if (known.length < 2) return <p className="py-6 text-center text-sm text-ink-muted">Ainda não há histórico suficiente.</p>
  const lo = Math.min(...known)
  const hi = Math.max(...known)
  const margin = (hi - lo) * 0.08 || Math.abs(hi) * 0.05 || 1
  const min = baseline === 'zero' ? Math.min(0, lo) : lo - margin
  const max = baseline === 'zero' ? Math.max(1, hi) : hi + margin
  const span = max - min || 1
  const x = (i: number) => pad.l + ((W - pad.l - pad.r) * i) / Math.max(months.length - 1, 1)
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - (v - min) / span)

  const segments = (points: (number | null)[]) => {
    const out: string[] = []
    let current = ''
    points.forEach((v, i) => {
      if (v === null) {
        if (current) out.push(current)
        current = ''
        return
      }
      current += `${current ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)} `
    })
    if (current) out.push(current)
    return out
  }

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Evolução: ${series.map((s) => s.label).join(', ')}`}>
      {min <= 0 && max >= 0 ? <line x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} stroke="var(--color-border)" strokeDasharray="3 4" /> : null}
      {series.map((s) =>
        segments(s.points).map((d, i) => (
          <path key={`${s.label}-${i}`} d={d} fill="none" stroke={s.color} strokeWidth={s.emphasis ? 2.5 : 1.75} strokeLinejoin="round" strokeLinecap="round" />
        )),
      )}
      {series.map((s) =>
        s.points.map((v, i) =>
          v === null ? null : (
            <circle key={`${s.label}-p${i}`} cx={x(i)} cy={y(v)} r={i === months.length - 1 ? 3.5 : s.emphasis ? 2 : 1.5} fill={s.color}>
              <title>{`${labelOf(months[i]!)} — ${s.label}: ${format(v)}`}</title>
            </circle>
          ),
        ),
      )}
      {months.map((m, i) =>
        i % Math.ceil(months.length / 8) === 0 || i === months.length - 1 ? (
          <text key={m} x={x(i)} y={H - 8} textAnchor={i === 0 ? 'start' : i === months.length - 1 ? 'end' : 'middle'} className="fill-ink-muted text-[11px]">
            {labelOf(m)}
          </text>
        ) : null,
      )}
      {series
        .filter((s) => s.emphasis)
        .map((s) => {
          const last = s.points[s.points.length - 1]
          return last === null || last === undefined ? null : (
            <text key={`${s.label}-v`} x={W - pad.r} y={y(last) - 9} textAnchor="end" className={cx('tabular fill-ink text-[12px] font-semibold', sensitive && 'money')}>
              {format(last)}
            </text>
          )
        })}
    </svg>
  )
}
