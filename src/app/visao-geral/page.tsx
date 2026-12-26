'use client'

import { ExternalLink, LogOut, RefreshCw } from 'lucide-react'
import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import type { ModuleStatus, OverviewResponse } from '@/app/api/overview/route'
import { CATEGORY_COLORS, Donut, MonthlyBars, MultiLineChart } from '@/components/charts'
import { LoginScreen, logout } from '@/components/connect-screens'
import { SideShell, sideAction } from '@/components/side-shell'
import { Banner, Money, Panel, StatCard } from '@/components/ui'
import { ApiError, api } from '@/lib/client-api'
import { MODULE_LABELS, MODULE_PATHS, type Module } from '@/lib/modules'

/** Cores fixas por série, para o total e cada módulo se reconhecerem entre gráficos. */
const COLOR = {
  total: 'var(--color-accent)',
  finance: CATEGORY_COLORS[2]!,
  investments: CATEGORY_COLORS[1]!,
}

function ModuleNotice({ module, status }: { module: Module; status: ModuleStatus }) {
  if (status.ok) return null
  return (
    <Banner tone={status.missing ? 'warning' : 'error'}>
      <strong className="block">{MODULE_LABELS[module]} {status.missing ? 'ainda não tem planilha' : 'ficou de fora'}</strong>
      {status.missing ? 'Os números abaixo não incluem esta área. ' : `${status.error} `}
      <Link href={MODULE_PATHS[module]} className="font-medium underline">
        {status.missing ? 'Configurar agora' : `Abrir ${MODULE_LABELS[module]}`}
      </Link>
    </Banner>
  )
}

/**
 * Visão geral: o patrimônio somando as duas planilhas. Só leitura — lançar e
 * editar acontece dentro de cada área. Regras em `src/overview/overview.ts`.
 */
export default function OverviewPage() {
  const [data, setData] = useState<OverviewResponse | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async (fresh = false) => {
    setLoading(true)
    try {
      setData(await api<OverviewResponse>(fresh ? '/api/overview?fresh=1' : '/api/overview'))
      setError(null)
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(String(e), 0))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  if (error?.needs === 'login') return <LoginScreen />

  const o = data?.overview
  const loaded = data ? new Date(data.loadedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : null

  return (
    <SideShell
      area="overview"
      footer={
        <>
          {data?.finance.ok ? (
            <a href={data.finance.spreadsheetUrl} target="_blank" rel="noreferrer" className={sideAction}>
              <ExternalLink size={16} /> Planilha de Finanças
            </a>
          ) : null}
          {data?.investments.ok ? (
            <a href={data.investments.spreadsheetUrl} target="_blank" rel="noreferrer" className={sideAction}>
              <ExternalLink size={16} /> Planilha de Investimentos
            </a>
          ) : null}
          <button onClick={() => void load(true)} disabled={loading} className={sideAction}>
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Atualizar
          </button>
          <button onClick={() => void logout()} className={sideAction}>
            <LogOut size={16} /> Sair
          </button>
          {loaded ? <p className="px-3 pt-1 text-[11px] text-ink-muted">Planilhas lidas às {loaded}</p> : null}
        </>
      }
    >
      {!data && loading ? (
        <p className="py-32 text-center text-sm text-ink-muted" role="status">
          Lendo as duas planilhas…
        </p>
      ) : !data || !o ? (
        <div className="mx-auto flex max-w-xl flex-col gap-3 py-24">
          <Banner tone="error">
            <strong className="block">Não consegui montar a visão geral.</strong>
            {error?.message}
          </Banner>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <ModuleNotice module="finance" status={data.finance} />
          <ModuleNotice module="investments" status={data.investments} />

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <StatCard label="Patrimônio total" hint="Saldo das contas + valor da carteira">
              <Money cents={o.totalCents} tone="auto" />
            </StatCard>
            <StatCard label="Finanças" hint={o.debtsCents < 0 ? `Já descontadas dívidas de cartão e contas negativas` : 'Saldo de todas as contas'}>
              {o.financeCents === null ? <span className="text-ink-muted">—</span> : <Money cents={o.financeCents} tone="auto" />}
            </StatCard>
            <StatCard label="Investimentos" hint="Valor de mercado da carteira, em reais">
              {o.investmentsCents === null ? <span className="text-ink-muted">—</span> : <Money cents={o.investmentsCents} />}
            </StatCard>
          </div>

          <Panel title="Evolução do patrimônio (24 meses)">
            <MultiLineChart
              months={o.series.map((p) => p.month)}
              series={[
                { label: 'Total', color: COLOR.total, points: o.series.map((p) => p.totalCents), emphasis: true },
                ...(data.finance.ok ? [{ label: 'Finanças', color: COLOR.finance, points: o.series.map((p) => p.financeCents) }] : []),
                ...(data.investments.ok ? [{ label: 'Investimentos', color: COLOR.investments, points: o.series.map((p) => p.investmentsCents) }] : []),
              ]}
            />
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-ink-muted">
              <Legend color={COLOR.total} label="Total" />
              {data.finance.ok ? <Legend color={COLOR.finance} label="Finanças" /> : null}
              {data.investments.ok ? <Legend color={COLOR.investments} label="Investimentos" /> : null}
              <span className="ml-auto">Mês sem registro da carteira fica em branco: o total só aparece quando os dois lados têm valor.</span>
            </div>
          </Panel>

          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
            <Panel title="Onde está o patrimônio">
              {o.composition.length === 0 ? (
                <p className="py-6 text-center text-sm text-ink-muted">Nada com saldo positivo ainda.</p>
              ) : (
                <div className="flex flex-wrap items-center gap-6">
                  <Donut centerLabel="Bruto" slices={o.composition.map((c) => ({ label: c.label, cents: c.cents }))} />
                  <ul className="flex min-w-48 flex-1 flex-col gap-2 text-sm">
                    {o.composition.map((c, i) => (
                      <li key={`${c.module}-${c.label}`} className="flex items-center gap-2">
                        <span className="size-2.5 shrink-0 rounded-full" style={{ background: CATEGORY_COLORS[i % CATEGORY_COLORS.length] }} />
                        <span className="truncate">{c.label}</span>
                        <span className="text-[11px] text-ink-muted">{MODULE_LABELS[c.module]}</span>
                        <Money cents={c.cents} className="ml-auto" />
                      </li>
                    ))}
                    {o.debtsCents < 0 ? (
                      <li className="flex items-center gap-2 border-t border-border pt-2 text-ink-muted">
                        <span className="size-2.5 shrink-0" />
                        Dívidas (cartões, contas negativas)
                        <Money cents={o.debtsCents} tone="auto" className="ml-auto" />
                      </li>
                    ) : null}
                  </ul>
                </div>
              )}
            </Panel>

            <Panel title="Receitas e despesas (12 meses)">
              {o.flows.length === 0 ? (
                <p className="py-6 text-center text-sm text-ink-muted">Vem da planilha de Finanças.</p>
              ) : (
                <>
                  <MonthlyBars points={o.flows} />
                  <div className="mt-3 flex gap-5 text-xs text-ink-muted">
                    <Legend color="var(--color-positive)" label="Receitas" />
                    <Legend color="var(--color-negative)" label="Despesas" />
                  </div>
                </>
              )}
            </Panel>
          </div>
        </div>
      )}
    </SideShell>
  )
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="size-2.5 rounded-full" style={{ background: color }} />
      {label}
    </span>
  )
}
