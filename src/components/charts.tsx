'use client'

import { useId } from 'react'
import { formatBRL } from '@/lib/money'
import { monthShort } from '@/lib/format'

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

export function Donut({ slices, size = 180 }: { slices: { label: string; cents: number }[]; size?: number }) {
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
        Total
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
