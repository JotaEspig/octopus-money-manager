'use client'

import { ArrowDown, ArrowUp, ChevronsUpDown, Eye, EyeOff, RefreshCw } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { CATEGORY_COLORS, Donut, MultiLineChart } from '@/components/charts'
import { Banner, Panel, Segmented, cx } from '@/components/ui'
import { ASSET_CLASS_LABELS, OBJECTIVE_LABELS, type AssetClass, type Position } from '@/investments/domain/types'
import type { InvestmentStats } from '@/investments/sheets/stats'
import { dateBR, dayMonth, monthShort } from '@/lib/format'
import { formatBRL } from '@/lib/money'

/**
 * Estatísticas da carteira: o Painel da planilha, refinado. Só apresenta — os
 * números chegam prontos de `/api/investimentos/stats`, calculados em
 * `src/investments/domain/` (os mesmos do MCP e do `inv:verify`).
 */

// ---------------------------------------------------------------------------
// Formatação

const brl = (reais: number) => formatBRL(Math.round(reais * 100))
const pctFormat = new Intl.NumberFormat('pt-BR', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })
const pct = (fraction: number | null | undefined, signed = false) =>
  fraction === null || fraction === undefined || !Number.isFinite(fraction) ? '—' : `${signed && fraction > 0 ? '+' : ''}${pctFormat.format(fraction)}`
const pp = (fraction: number) => `${fraction > 0 ? '+' : fraction < 0 ? '−' : ''}${Math.abs(fraction * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} p.p.`
const native = (value: number, currency: string) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: value < 10 ? 4 : 2 }).format(value)
const tone = (v: number | null | undefined) => (v === null || v === undefined || v === 0 ? 'text-ink' : v > 0 ? 'text-positive' : 'text-negative')

/** Valor em reais: some no modo "ocultar valores". */
function Money({ reais, className, signed = false }: { reais: number; className?: string; signed?: boolean }) {
  return <span className={cx('money tabular whitespace-nowrap', className)}>{signed && reais > 0 ? '+' : ''}{brl(reais)}</span>
}

// Cores fixas por classe (a mesma classe tem a mesma cor em toda a tela).
const CLASS_COLOR: Record<AssetClass, string> = {
  fixed_income: CATEGORY_COLORS[2]!,
  intl_stock: CATEGORY_COLORS[4]!,
  br_stock: CATEGORY_COLORS[1]!,
  br_fii: CATEGORY_COLORS[5]!,
}
const PORTFOLIO_COLOR = 'var(--color-accent)'
const CDI_COLOR = 'oklch(62% 0.03 250)'

// ---------------------------------------------------------------------------
// Peças

function Kpi({ label, children, hint, accent }: { label: string; children: ReactNode; hint?: ReactNode; accent?: string }) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-border bg-surface-raised px-5 py-4">
      {accent ? <span className="absolute inset-y-0 left-0 w-1" style={{ background: accent }} /> : null}
      <p className="text-xs font-medium text-ink-muted">{label}</p>
      <div className="mt-1 text-2xl font-semibold tracking-tight">{children}</div>
      {hint ? <div className="mt-1 text-xs text-ink-muted">{hint}</div> : null}
    </div>
  )
}

function Legend({ items }: { items: { color: string; label: string; dashed?: boolean }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded-full" style={{ background: i.color }} />
          {i.label}
        </span>
      ))}
    </div>
  )
}

/** Chip do desvio da meta: perto da meta é neutro; longe, mostra o lado. */
function DriftChip({ drift }: { drift: number | null }) {
  if (drift === null) return <span className="text-ink-muted">—</span>
  const near = Math.abs(drift) < 0.02
  return (
    <span
      className={cx(
        'inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold tabular',
        near ? 'bg-surface-sunken text-ink-muted' : drift > 0 ? 'bg-warning/15 text-warning' : 'bg-accent/15 text-accent',
      )}
      title={near ? 'Dentro de 2 p.p. da meta' : drift > 0 ? 'Acima da meta' : 'Abaixo da meta'}
    >
      {pp(drift)}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Rentabilidade × CDI

function PerformancePanel({ stats }: { stats: InvestmentStats }) {
  const [mode, setMode] = useState<'pct' | 'brl'>('pct')
  const o = stats.overview

  const chart =
    mode === 'pct' ? (
      <MultiLineChart
        months={stats.cumulative.map((p) => p.date)}
        labelOf={dayMonth}
        format={(v) => pct(v / 10_000, true)}
        sensitive={false}
        width={760}
        series={[
          { label: 'CDI', color: CDI_COLOR, points: stats.cumulative.map((p) => Math.round(p.cdi * 10_000)) },
          { label: 'Carteira', color: PORTFOLIO_COLOR, points: stats.cumulative.map((p) => Math.round(p.portfolio * 10_000)), emphasis: true },
        ]}
      />
    ) : (
      <MultiLineChart
        months={stats.benchmark.map((p) => p.date)}
        labelOf={dayMonth}
        width={760}
        baseline="auto"
        series={[
          { label: 'Mesmo dinheiro no CDI', color: CDI_COLOR, points: stats.benchmark.map((p) => Math.round(p.cdiBRL * 100)) },
          { label: 'Carteira', color: PORTFOLIO_COLOR, points: stats.benchmark.map((p) => Math.round(p.portfolioBRL * 100)), emphasis: true },
        ]}
      />
    )

  const rows = o
    ? o.lastMonths.isFullHistory
      ? [{ label: `Desde o início (${dateBR(o.total.start)})`, p: o.total }]
      : [
          { label: 'Últimos 12 meses', p: o.lastMonths },
          { label: `Desde o início (${dateBR(o.total.start)})`, p: o.total },
        ]
    : []

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
      <Panel
        className="xl:col-span-2"
        title="Rentabilidade × CDI"
        action={
          <Segmented
            className="w-52"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'pct', label: 'Em %' },
              { value: 'brl', label: 'Em R$' },
            ]}
          />
        }
      >
        {chart}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <Legend
            items={[
              { color: PORTFOLIO_COLOR, label: 'Carteira' },
              { color: CDI_COLOR, label: mode === 'pct' ? 'CDI' : 'Mesmo dinheiro no CDI' },
            ]}
          />
          <p className="text-xs text-ink-muted">
            {mode === 'pct'
              ? 'Acumulado e ponderado pelo tempo: aporte não conta como rendimento.'
              : 'Quanto valeria cada aporte se tivesse ido 100% para o CDI na mesma data.'}
          </p>
        </div>
      </Panel>

      <Panel title="Como a carteira vai">
        {o ? (
          <div className="flex flex-col gap-4">
            {rows.map(({ label, p }) => {
              const diff = p.portfolioReturn === null ? null : p.portfolioReturn - p.cdiReturn
              const ofCdi = p.portfolioReturn !== null && p.cdiReturn > 0 ? p.portfolioReturn / p.cdiReturn : null
              return (
                <div key={label} className="rounded-xl bg-surface-sunken/60 p-4">
                  <p className="text-xs font-medium text-ink-muted">{label}</p>
                  <div className="mt-2 grid grid-cols-2 gap-3">
                    <div>
                      <p className="text-[11px] text-ink-muted">Carteira</p>
                      <p className={cx('text-xl font-semibold tabular', tone(p.portfolioReturn))}>{pct(p.portfolioReturn, true)}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-ink-muted">CDI</p>
                      <p className="text-xl font-semibold tabular text-ink-muted">{pct(p.cdiReturn, true)}</p>
                    </div>
                  </div>
                  {diff !== null ? (
                    <p className="mt-2 text-xs text-ink-muted">
                      <span className={cx('font-semibold', tone(diff))}>{pp(diff)}</span> contra o CDI
                      {ofCdi !== null ? <> · {pct(ofCdi)} do CDI</> : null}
                    </p>
                  ) : null}
                </div>
              )
            })}
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-[11px] text-ink-muted">Ao ano (CAGR)</dt>
                <dd className={cx('font-semibold tabular', tone(o.total.cagr))}>{o.total.cagr === null ? '—' : pct(o.total.cagr, true)}</dd>
              </div>
              <div>
                <dt className="text-[11px] text-ink-muted">Ao ano (XIRR)</dt>
                <dd className={cx('font-semibold tabular', tone(stats.performance.annualizedReturn))}>{pct(stats.performance.annualizedReturn, true)}</dd>
              </div>
            </dl>
            {o.total.cagr === null ? <p className="text-[11px] text-ink-muted">O CAGR aparece com um ano de histórico. O XIRR anualiza pelos aportes e oscila muito no começo.</p> : null}
          </div>
        ) : (
          <p className="py-6 text-center text-sm text-ink-muted">O Apps Script ainda não gravou nenhum snapshot no Histórico.</p>
        )}
      </Panel>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Alocação

type ReturnWindow = 'total' | 'fiveYears' | 'twelveMonths'

interface AllocationRow {
  key: string
  label: string
  color: string
  valueBRL: number
  share: number
  target: number | null
  drift: number | null
  returns: Record<ReturnWindow, number | null> | null
}

function AllocationPanel({ stats }: { stats: InvestmentStats }) {
  const [view, setView] = useState<'class' | 'objective'>('class')
  const [window, setWindow] = useState<ReturnWindow>('total')

  const rows: AllocationRow[] = useMemo(() => {
    if (view === 'class') {
      return stats.byClass
        .filter((r) => r.valueBRL > 0 || (r.target ?? 0) > 0)
        .map((r) => ({ key: r.assetClass, label: r.label, color: CLASS_COLOR[r.assetClass], valueBRL: r.valueBRL, share: r.share, target: r.target, drift: r.drift, returns: r.returns }))
    }
    const list: AllocationRow[] = stats.byObjective.map((r, i) => ({
      key: r.objective,
      label: r.label,
      color: CATEGORY_COLORS[i % CATEGORY_COLORS.length]!,
      valueBRL: r.valueBRL,
      share: r.share,
      target: r.target,
      drift: r.drift,
      returns: r.returns,
    }))
    if (stats.unclassifiedBRL > 0) {
      list.push({ key: 'none', label: 'Sem objetivo', color: 'var(--color-border)', valueBRL: stats.unclassifiedBRL, share: stats.unclassifiedBRL / stats.totalBRL, target: null, drift: null, returns: null })
    }
    return list
  }, [stats, view])

  // Com histórico curto as três janelas dão o mesmo número: o seletor só confundiria.
  const windowsDiffer = [...stats.byClass, ...stats.byObjective].some(
    (r) => r.returns.total !== r.returns.twelveMonths || r.returns.total !== r.returns.fiveYears,
  )
  const scale = Math.max(0.0001, ...rows.flatMap((r) => [r.share, r.target ?? 0])) * 1.08
  const sinceLabel = stats.performance.firstTradeDate ? monthShort(stats.performance.firstTradeDate.slice(0, 7)) : null

  return (
    <Panel
      title="Alocação"
      action={
        <div className="flex flex-wrap items-center gap-2">
          {windowsDiffer ? (
            <Segmented
              className="w-72"
              value={window}
              onChange={setWindow}
              options={[
                { value: 'total', label: 'Total' },
                { value: 'fiveYears', label: '5 anos' },
                { value: 'twelveMonths', label: '12 meses' },
              ]}
            />
          ) : null}
          <Segmented
            className="w-56"
            value={view}
            onChange={setView}
            options={[
              { value: 'class', label: 'Por classe' },
              { value: 'objective', label: 'Por objetivo' },
            ]}
          />
        </div>
      }
    >
      <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-[200px_1fr]">
        <div className="flex justify-center">
          <DonutColored rows={rows} />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] font-medium uppercase tracking-wide text-ink-muted">
                <th className="pb-2 font-medium">{view === 'class' ? 'Classe' : 'Objetivo'}</th>
                <th className="pb-2 text-right font-medium">Valor</th>
                <th className="w-[34%] pb-2 pl-6 font-medium">Atual × meta</th>
                <th className="pb-2 text-right font-medium">Atual</th>
                <th className="pb-2 text-right font-medium">Meta</th>
                <th className="pb-2 text-right font-medium">Desvio</th>
                <th className="pb-2 text-right font-medium">Rendimento</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const ret = r.returns ? r.returns[window] : null
                return (
                  <tr key={r.key} className="border-t border-border/70">
                    <td className="py-2.5 pr-3">
                      <span className="inline-flex items-center gap-2">
                        <span className="size-2.5 shrink-0 rounded-full" style={{ background: r.color }} />
                        {r.label}
                      </span>
                    </td>
                    <td className="py-2.5 text-right">
                      <Money reais={r.valueBRL} />
                    </td>
                    <td className="py-2.5 pl-6 pr-5">
                      <div className="relative h-2.5 rounded-full bg-surface-sunken">
                        <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(r.share / scale) * 100}%`, background: r.color }} />
                        {r.target !== null && r.target > 0 ? (
                          <div className="absolute -inset-y-1 w-0.5 rounded-full bg-ink" style={{ left: `${(r.target / scale) * 100}%` }} title={`Meta ${pct(r.target)}`} />
                        ) : null}
                      </div>
                    </td>
                    <td className="py-2.5 text-right font-semibold tabular">{pct(r.share)}</td>
                    <td className="py-2.5 text-right tabular text-ink-muted">{r.target === null ? '—' : pct(r.target)}</td>
                    <td className="py-2.5 text-right">
                      <DriftChip drift={r.target === null ? null : r.drift} />
                    </td>
                    <td className={cx('py-2.5 text-right font-medium tabular', tone(ret))}>{pct(ret, true)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p className="mt-3 text-xs text-ink-muted">
            O traço na barra é a meta (aba Config da planilha). Rendimento em reais, com proventos e câmbio, ponderado pelo tempo.
            {!windowsDiffer && sinceLabel ? ` Histórico desde ${sinceLabel}: total, 5 anos e 12 meses ainda coincidem.` : ''}
          </p>
        </div>
      </div>
    </Panel>
  )
}

function DonutColored({ rows }: { rows: AllocationRow[] }) {
  // A rosca usa a paleta por índice; reordenar não muda a cor, então desenhamos com as cores da linha.
  const size = 190
  const r = size / 2 - 14
  const c = 2 * Math.PI * r
  const total = rows.reduce((s, x) => s + x.valueBRL, 0)
  let offset = 0
  if (total <= 0) return <Donut slices={[]} size={size} />
  return (
    <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label="Alocação da carteira">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-surface-sunken)" strokeWidth={22} />
      {rows.map((row) => {
        const len = (row.valueBRL / total) * c
        const el = (
          <circle
            key={row.key}
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={row.color}
            strokeWidth={22}
            strokeDasharray={`${Math.max(len - 1.5, 0)} ${c}`}
            strokeDashoffset={-offset}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          >
            <title>{`${row.label}: ${pct(row.share)}`}</title>
          </circle>
        )
        offset += len
        return el
      })}
      <text x="50%" y="47%" textAnchor="middle" className="fill-ink-muted text-[11px]">
        Patrimônio
      </text>
      <text x="50%" y="57%" textAnchor="middle" className="money tabular fill-ink text-[13px] font-semibold">
        {brl(total)}
      </text>
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Fluxo mensal, exposição

function FlowBars({ flows }: { flows: InvestmentStats['flows'] }) {
  const W = 760
  const H = 220
  const pad = { l: 8, r: 8, t: 12, b: 26 }
  const up = Math.max(1, ...flows.map((f) => f.boughtBRL + f.incomeBRL))
  const down = Math.max(0, ...flows.map((f) => f.soldBRL))
  const span = up + down
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * ((up - v) / span)
  const slot = (W - pad.l - pad.r) / flows.length
  const bar = Math.min(20, slot * 0.62)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Aportes, vendas e proventos por mês">
      <line x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} stroke="var(--color-border)" />
      {flows.map((f, i) => {
        const x = pad.l + slot * i + (slot - bar) / 2
        const label = monthShort(f.month)
        return (
          <g key={f.month}>
            {f.boughtBRL > 0 ? (
              <rect x={x} y={y(f.boughtBRL)} width={bar} height={y(0) - y(f.boughtBRL)} rx={3} fill={PORTFOLIO_COLOR}>
                <title>{`${label} — aportes ${brl(f.boughtBRL)}`}</title>
              </rect>
            ) : null}
            {f.incomeBRL > 0 ? (
              <rect x={x} y={y(f.boughtBRL + f.incomeBRL)} width={bar} height={Math.max(y(f.boughtBRL) - y(f.boughtBRL + f.incomeBRL), 2)} rx={2} fill={CATEGORY_COLORS[2]}>
                <title>{`${label} — proventos ${brl(f.incomeBRL)}`}</title>
              </rect>
            ) : null}
            {f.soldBRL > 0 ? (
              <rect x={x} y={y(0)} width={bar} height={y(-f.soldBRL) - y(0)} rx={3} fill={CATEGORY_COLORS[0]}>
                <title>{`${label} — vendas ${brl(f.soldBRL)}`}</title>
              </rect>
            ) : null}
            {i % Math.ceil(flows.length / 8) === 0 || i === flows.length - 1 ? (
              <text x={x + bar / 2} y={H - 8} textAnchor="middle" className="fill-ink-muted text-[11px]">
                {label}
              </text>
            ) : null}
          </g>
        )
      })}
    </svg>
  )
}

/** A partir do primeiro mês com movimento (mínimo de 6 meses): carteira nova não vira um gráfico vazio. */
function visibleFlows(flows: InvestmentStats['flows']): InvestmentStats['flows'] {
  const first = flows.findIndex((f) => f.boughtBRL || f.soldBRL || f.incomeBRL)
  return first < 0 ? flows.slice(-6) : flows.slice(Math.min(first, flows.length - 6))
}

function FlowsPanel({ stats }: { stats: InvestmentStats }) {
  const shown = visibleFlows(stats.flows)
  const last12 = stats.flows.slice(-12)
  const sum = (k: 'boughtBRL' | 'soldBRL' | 'incomeBRL') => last12.reduce((s, f) => s + f[k], 0)
  const months = last12.filter((f) => f.boughtBRL > 0).length
  return (
    <Panel title={`Aportes, vendas e proventos (${shown.length} meses)`} className="xl:col-span-2">
      <FlowBars flows={shown} />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <Legend
          items={[
            { color: PORTFOLIO_COLOR, label: 'Aportes' },
            { color: CATEGORY_COLORS[2]!, label: 'Proventos' },
            { color: CATEGORY_COLORS[0]!, label: 'Vendas' },
          ]}
        />
        <p className="text-xs text-ink-muted">
          12 meses: <Money reais={sum('boughtBRL')} className="font-medium text-ink" /> aportados em {months} {months === 1 ? 'mês' : 'meses'}
          {sum('soldBRL') > 0 ? (
            <>
              {' '}· <Money reais={sum('soldBRL')} className="font-medium text-ink" /> vendidos
            </>
          ) : null}
        </p>
      </div>
    </Panel>
  )
}

function ExposurePanel({ stats }: { stats: InvestmentStats }) {
  const colors = [PORTFOLIO_COLOR, CATEGORY_COLORS[1]!, CATEGORY_COLORS[5]!]
  return (
    <Panel title="Exposição e concentração">
      <div className="flex flex-col gap-5">
        <div>
          <p className="text-xs font-medium text-ink-muted">Por moeda</p>
          <div className="mt-2 flex h-3 overflow-hidden rounded-full bg-surface-sunken">
            {stats.currencies.map((c, i) => (
              <div key={c.currency} style={{ width: `${c.share * 100}%`, background: colors[i % colors.length] }} title={`${c.currency}: ${pct(c.share)}`} />
            ))}
          </div>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {stats.currencies.map((c, i) => (
              <li key={c.currency} className="flex items-center gap-2">
                <span className="size-2.5 rounded-full" style={{ background: colors[i % colors.length] }} />
                {c.currency === 'BRL' ? 'Real' : c.currency === 'USD' ? 'Dólar' : c.currency}
                <span className="ml-auto font-semibold tabular">{pct(c.share)}</span>
                <Money reais={c.valueBRL} className="w-28 text-right text-ink-muted" />
              </li>
            ))}
          </ul>
          {stats.currencies.some((c) => c.currency === 'USD') ? (
            <p className="mt-1 text-[11px] text-ink-muted">Câmbio de hoje: US$ 1 = {native(stats.fxRate, 'BRL')}</p>
          ) : null}
        </div>
        <div>
          <p className="text-xs font-medium text-ink-muted">5 maiores posições</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular">{pct(stats.top5Share)}</span>
            <span className="text-xs text-ink-muted">do patrimônio, em {stats.positions.length} posições</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-sunken">
            <div className="h-full rounded-full bg-accent" style={{ width: `${stats.top5Share * 100}%` }} />
          </div>
        </div>
      </div>
    </Panel>
  )
}

// ---------------------------------------------------------------------------
// Evolução

function EvolutionPanel({ stats }: { stats: InvestmentStats }) {
  const last = stats.evolution.at(-1)
  return (
    <Panel title="Patrimônio × aportado">
      <MultiLineChart
        months={stats.evolution.map((p) => p.date)}
        labelOf={dayMonth}
        height={240}
        baseline="auto"
        series={[
          { label: 'Aportado líquido', color: CDI_COLOR, points: stats.evolution.map((p) => Math.round(p.investedBRL * 100)) },
          { label: 'Patrimônio', color: PORTFOLIO_COLOR, points: stats.evolution.map((p) => Math.round(p.valueBRL * 100)), emphasis: true },
        ]}
      />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <Legend
          items={[
            { color: PORTFOLIO_COLOR, label: 'Patrimônio' },
            { color: CDI_COLOR, label: 'Aportado líquido (compras − vendas − proventos)' },
          ]}
        />
        {last ? (
          <p className="text-xs text-ink-muted">
            A distância entre as linhas é o resultado:{' '}
            <Money reais={last.valueBRL - last.investedBRL} signed className={cx('font-semibold', tone(last.valueBRL - last.investedBRL))} />
          </p>
        ) : null}
      </div>
    </Panel>
  )
}

// ---------------------------------------------------------------------------
// Posições

type SortKey = 'value' | 'return' | 'symbol' | 'income'

function PositionsPanel({ stats }: { stats: InvestmentStats }) {
  const classes = [...new Set(stats.positions.map((p) => p.assetClass))]
  const [filter, setFilter] = useState<AssetClass | 'all'>('all')
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'value', desc: true })

  const rows = useMemo(() => {
    const list = stats.positions.filter((p) => filter === 'all' || p.assetClass === filter)
    const get = (p: Position) =>
      sort.key === 'value' ? p.marketValueBRL : sort.key === 'return' ? p.returnBRL.percent : sort.key === 'income' ? p.incomeBRL : p.symbol
    return [...list].sort((a, b) => {
      const x = get(a)
      const y = get(b)
      const cmp = typeof x === 'string' ? x.localeCompare(String(y)) : x - (y as number)
      return sort.desc ? -cmp : cmp
    })
  }, [stats.positions, filter, sort])

  const header = (key: SortKey, label: string, align: 'left' | 'right' = 'right') => {
    const active = sort.key === key
    const Icon = !active ? ChevronsUpDown : sort.desc ? ArrowDown : ArrowUp
    return (
      <th className={cx('pb-2 font-medium', align === 'right' ? 'text-right' : 'text-left')}>
        <button
          type="button"
          onClick={() => setSort({ key, desc: active ? !sort.desc : key !== 'symbol' })}
          className={cx('inline-flex items-center gap-1 uppercase tracking-wide hover:text-ink', active && 'text-ink')}
        >
          {label}
          <Icon size={12} />
        </button>
      </th>
    )
  }

  const maxValue = Math.max(1, ...stats.positions.map((p) => p.marketValueBRL))

  return (
    <Panel
      title="Posições"
      action={
        <Segmented
          className={classes.length > 2 ? 'w-[34rem]' : 'w-80'}
          value={filter}
          onChange={setFilter}
          options={[{ value: 'all' as const, label: 'Todas' }, ...classes.map((c) => ({ value: c, label: ASSET_CLASS_LABELS[c] }))]}
        />
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] font-medium text-ink-muted">
              {header('symbol', 'Ativo', 'left')}
              <th className="pb-2 text-right font-medium uppercase tracking-wide">Preço médio</th>
              <th className="pb-2 text-right font-medium uppercase tracking-wide">Cotação</th>
              {header('value', 'Valor')}
              <th className="w-36 pb-2 pl-4 font-medium uppercase tracking-wide">Na carteira</th>
              {header('return', 'Rendimento')}
              {header('income', 'Proventos')}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const fixed = p.assetClass === 'fixed_income'
              const share = stats.totalBRL > 0 ? p.marketValueBRL / stats.totalBRL : 0
              return (
                <tr key={p.symbol} className="border-t border-border/70 align-middle">
                  <td className="py-2.5 pr-3">
                    <div className="flex items-center gap-2.5">
                      <span className="h-7 w-1 shrink-0 rounded-full" style={{ background: CLASS_COLOR[p.assetClass] }} />
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{fixed ? p.name : p.symbol}</p>
                        <p className="truncate text-xs text-ink-muted">
                          {fixed ? ASSET_CLASS_LABELS[p.assetClass] : p.name}
                          {p.objective ? ` · ${OBJECTIVE_LABELS[p.objective]}` : ''}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="py-2.5 text-right tabular text-ink-muted">{fixed ? '—' : <span className="money">{native(p.avgPriceNative, p.currency)}</span>}</td>
                  <td className="py-2.5 text-right tabular">{fixed ? '—' : native(p.currentPrice, p.currency)}</td>
                  <td className="py-2.5 text-right font-medium">
                    <Money reais={p.marketValueBRL} />
                  </td>
                  <td className="py-2.5 pl-4">
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-sunken">
                        <div className="h-full rounded-full" style={{ width: `${(p.marketValueBRL / maxValue) * 100}%`, background: CLASS_COLOR[p.assetClass] }} />
                      </div>
                      <span className="w-12 text-right text-xs tabular text-ink-muted">{pct(share)}</span>
                    </div>
                  </td>
                  <td className="py-2.5 text-right">
                    <p className={cx('font-semibold tabular', tone(p.returnBRL.percent))}>{pct(p.returnBRL.percent, true)}</p>
                    <p className={cx('text-xs', tone(p.returnBRL.absolute))}>
                      <Money reais={p.returnBRL.absolute} signed />
                    </p>
                  </td>
                  <td className="py-2.5 text-right text-ink-muted">{p.incomeBRL > 0 ? <Money reais={p.incomeBRL} /> : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-ink-muted">
        Rendimento em reais, com câmbio e proventos, sobre o custo (preço médio pela regra da RFB). Preço médio e cotação na moeda do ativo.
      </p>
    </Panel>
  )
}

// ---------------------------------------------------------------------------
// Tela

const HIDE_KEY = 'octopus:inv-hide-values'

function useHideValues(): [boolean, () => void] {
  const [hidden, setHidden] = useState(false)
  useEffect(() => {
    try {
      setHidden(localStorage.getItem(HIDE_KEY) === '1')
    } catch {
      // Sem localStorage: começa visível.
    }
  }, [])
  const toggle = () =>
    setHidden((h) => {
      try {
        localStorage.setItem(HIDE_KEY, h ? '0' : '1')
      } catch {
        // Só não lembra na próxima visita.
      }
      return !h
    })
  return [hidden, toggle]
}

export function StatsView({ stats, loading, onReload }: { stats: InvestmentStats; loading: boolean; onReload: () => void }) {
  const [hidden, toggleHidden] = useHideValues()
  const p = stats.performance
  const o = stats.overview
  const vsCdi = o && o.total.portfolioReturn !== null ? o.total.portfolioReturn - o.total.cdiReturn : null

  return (
    <div className={cx('flex flex-col gap-5', hidden && 'hide-values')}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Estatísticas</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Carteira em {dateBR(stats.asOf)}
            {p.firstTradeDate ? ` · desde ${dateBR(p.firstTradeDate)}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-1 text-sm">
          <button onClick={toggleHidden} className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink">
            {hidden ? <Eye size={16} /> : <EyeOff size={16} />} {hidden ? 'Mostrar valores' : 'Ocultar valores'}
          </button>
          <button onClick={onReload} disabled={loading} className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink disabled:opacity-60">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Atualizar
          </button>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Patrimônio" accent={PORTFOLIO_COLOR} hint={<>Aportado líquido <Money reais={p.investedBRL} /></>}>
          <Money reais={stats.totalBRL} />
        </Kpi>
        <Kpi label="Resultado" accent={p.gainBRL >= 0 ? 'var(--color-positive)' : 'var(--color-negative)'} hint={<>{pct(p.simpleReturn, true)} sobre o aportado, com proventos</>}>
          <Money reais={p.gainBRL} signed className={tone(p.gainBRL)} />
        </Kpi>
        <Kpi
          label="Rentabilidade × CDI"
          accent={CDI_COLOR}
          hint={vsCdi !== null ? <><span className={cx('font-semibold', tone(vsCdi))}>{pp(vsCdi)}</span> desde o início</> : 'Sem histórico ainda'}
        >
          <span className={tone(o?.total.portfolioReturn)}>{pct(o?.total.portfolioReturn, true)}</span>
          <span className="ml-2 text-base font-medium text-ink-muted">vs {pct(o?.total.cdiReturn, true)}</span>
        </Kpi>
        <Kpi label="Proventos recebidos" accent={CATEGORY_COLORS[2]} hint={<>Últimos 12 meses <Money reais={stats.income.last12MonthsBRL} /></>}>
          <Money reais={stats.income.totalBRL} />
        </Kpi>
      </div>

      <PerformancePanel stats={stats} />
      <AllocationPanel stats={stats} />
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <FlowsPanel stats={stats} />
        <ExposurePanel stats={stats} />
      </div>
      <EvolutionPanel stats={stats} />
      <PositionsPanel stats={stats} />

      {stats.history.length === 0 ? (
        <Banner>O Histórico da planilha está vazio: ative a atualização diária (menu Carteira) para os gráficos de evolução aparecerem.</Banner>
      ) : null}
    </div>
  )
}
