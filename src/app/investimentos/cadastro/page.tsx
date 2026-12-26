'use client'

import { Check, Pencil, X } from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Banner } from '@/components/ui'
import { Button, Field, Input, Select } from '@/investments/components/form'
import { Card, PageHeader } from '@/investments/components/shell'
import {
  ASSET_CLASSES,
  ASSET_CLASS_LABELS,
  CLASS_EXCHANGES,
  EXCHANGE_LABELS,
  FIXED_INCOME_INDEXERS,
  FIXED_INCOME_INDEXER_LABELS,
  OBJECTIVES,
  OBJECTIVE_LABELS,
  type Asset,
  type AssetClass,
  type Exchange,
  type FixedIncomeContract,
  type Objective,
} from '@/investments/domain/types'
import { ApiError, api } from '@/lib/client-api'

/**
 * Cadastro dos investimentos: o que antes se editava direto na planilha
 * (metas da aba Config, dados de Ativos e Contratos RF). Ticker/ID e classe
 * não mudam aqui — são a chave das operações e a base do histórico por classe.
 */

type Targets = { class: Partial<Record<AssetClass, number>>; objective: Partial<Record<Objective, number>> }

const toPct = (f: number | undefined) => (f === undefined ? '' : String(Math.round(f * 1000) / 10).replace('.', ','))
const fromPct = (s: string) => {
  const n = Number(s.replace(',', '.'))
  return s.trim() === '' || !Number.isFinite(n) ? undefined : n / 100
}

function TargetsCard() {
  const [targets, setTargets] = useState<Targets | null>(null)
  const [draft, setDraft] = useState<{ class: Record<string, string>; objective: Record<string, string> }>({ class: {}, objective: {} })
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api<Targets>('/api/investimentos/targets').then((t) => {
      setTargets(t)
      setDraft({
        class: Object.fromEntries(ASSET_CLASSES.map((c) => [c, toPct(t.class[c])])),
        objective: Object.fromEntries(OBJECTIVES.map((o) => [o, toPct(t.objective[o])])),
      })
    }, (e: unknown) => setMessage({ tone: 'error', text: e instanceof Error ? e.message : String(e) }))
  }, [])

  const sum = (r: Record<string, string>) => Object.values(r).reduce((s, v) => s + (fromPct(v) ?? 0), 0)

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setMessage(null)
    try {
      const body: Targets = {
        class: Object.fromEntries(Object.entries(draft.class).map(([k, v]) => [k, fromPct(v)]).filter(([, v]) => v !== undefined)),
        objective: Object.fromEntries(Object.entries(draft.objective).map(([k, v]) => [k, fromPct(v)]).filter(([, v]) => v !== undefined)),
      }
      await api<void>('/api/investimentos/targets', { method: 'PUT', body: JSON.stringify(body) })
      setMessage({ tone: 'ok', text: 'Metas salvas.' })
    } catch (e) {
      setMessage({ tone: 'error', text: e instanceof ApiError ? Object.values(e.fields)[0] ?? e.message : String(e) })
    } finally {
      setBusy(false)
    }
  }

  const column = (kind: 'class' | 'objective', keys: readonly string[], label: (k: string) => string) => {
    const total = sum(draft[kind]) * 100
    return (
      <div className="flex flex-col gap-2">
        {keys.map((k) => (
          <label key={k} className="flex items-center gap-3 text-sm">
            <span className="min-w-0 flex-1">{label(k)}</span>
            <span className="w-24 shrink-0">
              <Input
                className="text-right"
                inputMode="decimal"
                placeholder="0"
                value={draft[kind][k] ?? ''}
                onChange={(e) => setDraft((d) => ({ ...d, [kind]: { ...d[kind], [k]: e.target.value } }))}
              />
            </span>
            <span className="w-4 text-ink-muted">%</span>
          </label>
        ))}
        <p className={`text-right text-xs ${total > 100.01 ? 'text-negative' : 'text-ink-muted'}`}>
          Soma: {total.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%
        </p>
      </div>
    )
  }

  return (
    <Card title="Metas de alocação" description="Quanto de cada classe e de cada objetivo você quer ter. É o traço das barras em Estatísticas.">
      {!targets ? (
        <p className="text-sm text-ink-muted">Carregando…</p>
      ) : (
        <form onSubmit={(e) => void save(e)} className="flex flex-col gap-5">
          <div className="grid gap-8 md:grid-cols-2">
            <div>
              <p className="mb-2 text-xs font-medium text-ink-muted">Por classe</p>
              {column('class', ASSET_CLASSES, (k) => ASSET_CLASS_LABELS[k as AssetClass])}
            </div>
            <div>
              <p className="mb-2 text-xs font-medium text-ink-muted">Por objetivo</p>
              {column('objective', OBJECTIVES, (k) => OBJECTIVE_LABELS[k as Objective])}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={busy}>
              {busy ? 'Salvando…' : 'Salvar metas'}
            </Button>
            {message ? <span className={`text-sm ${message.tone === 'ok' ? 'text-positive' : 'text-negative'}`}>{message.text}</span> : null}
          </div>
        </form>
      )}
    </Card>
  )
}

function AssetRow({ asset, onSaved }: { asset: Asset; onSaved: () => void }) {
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({ name: asset.name, broker: asset.broker, objective: asset.objective, exchange: asset.exchange })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const exchanges: readonly Exchange[] = asset.assetClass === 'fixed_income' ? [] : CLASS_EXCHANGES[asset.assetClass]

  async function save() {
    setBusy(true)
    setError(null)
    try {
      await api(`/api/investimentos/assets/${encodeURIComponent(asset.symbol)}`, { method: 'PUT', body: JSON.stringify(form) })
      setEditing(false)
      onSaved()
    } catch (e) {
      setError(e instanceof ApiError ? Object.values(e.fields)[0] ?? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  if (!editing) {
    return (
      <li className="flex items-center gap-4 py-2.5 text-sm">
        <span className="w-20 font-semibold">{asset.symbol}</span>
        <span className="min-w-0 flex-1 truncate">{asset.name}</span>
        <span className="hidden w-32 text-ink-muted md:block">{ASSET_CLASS_LABELS[asset.assetClass]}</span>
        <span className="hidden w-40 truncate text-ink-muted md:block">{asset.objective ? OBJECTIVE_LABELS[asset.objective] : 'Sem objetivo'}</span>
        <span className="w-28 text-ink-muted">{asset.exchange ? EXCHANGE_LABELS[asset.exchange].split(' ')[0] : '—'}</span>
        <button type="button" aria-label={`Editar ${asset.symbol}`} onClick={() => setEditing(true)} className="rounded-md p-1.5 text-ink-muted hover:bg-surface-sunken hover:text-ink">
          <Pencil size={15} />
        </button>
      </li>
    )
  }

  return (
    <li className="flex flex-col gap-3 rounded-xl bg-surface-sunken/60 p-4 text-sm">
      <p className="font-semibold">
        {asset.symbol} <span className="font-normal text-ink-muted">· {ASSET_CLASS_LABELS[asset.assetClass]}</span>
      </p>
      <div className="grid gap-3 md:grid-cols-4">
        <Field label="Nome">
          <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label="Corretora">
          <Input value={form.broker} onChange={(e) => setForm({ ...form, broker: e.target.value })} />
        </Field>
        <Field label="Objetivo">
          <Select value={form.objective} onChange={(e) => setForm({ ...form, objective: e.target.value as Objective })}>
            {OBJECTIVES.map((o) => (
              <option key={o} value={o}>
                {OBJECTIVE_LABELS[o]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Bolsa" hint="Muda a fonte de preço e recalcula o histórico">
          <Select value={form.exchange} onChange={(e) => setForm({ ...form, exchange: e.target.value as Exchange })}>
            {exchanges.map((x) => (
              <option key={x} value={x}>
                {EXCHANGE_LABELS[x]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {error ? <span className="text-negative">{error}</span> : null}
      <div className="flex gap-2">
        <Button type="button" disabled={busy} onClick={() => void save()}>
          {busy ? 'Salvando e recalculando…' : 'Salvar'}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
          Cancelar
        </Button>
      </div>
    </li>
  )
}

function ContractRow({ contract, onSaved }: { contract: FixedIncomeContract; onSaved: () => void }) {
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({ ...contract, ratePct: String(Math.round(contract.rate * 10_000) / 100).replace('.', ',') })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function save() {
    setBusy(true)
    setError(null)
    try {
      const { ratePct, marketValue: _mv, symbol: _s, ...rest } = form
      await api(`/api/investimentos/contracts/${encodeURIComponent(contract.symbol)}`, { method: 'PUT', body: JSON.stringify({ ...rest, rate: Number(ratePct.replace(',', '.')) / 100 }) })
      setEditing(false)
      onSaved()
    } catch (e) {
      setError(e instanceof ApiError ? Object.values(e.fields)[0] ?? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const rateLabel = form.indexer === 'cdi' ? '% do CDI' : form.indexer === 'ipca' ? 'Cupom real (% a.a.)' : 'Taxa (% a.a.)'

  if (!editing) {
    return (
      <li className="flex items-center gap-4 py-2.5 text-sm">
        <span className="min-w-0 flex-1 truncate font-medium">{contract.name}</span>
        <span className="hidden w-32 text-ink-muted md:block">{FIXED_INCOME_INDEXER_LABELS[contract.indexer]}</span>
        <span className="w-24 tabular text-ink-muted">{(contract.rate * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%</span>
        <span className="hidden w-36 whitespace-nowrap text-ink-muted md:block">vence {contract.maturity.split('-').reverse().join('/')}</span>
        <span className="hidden w-40 truncate text-ink-muted md:block">{contract.objective ? OBJECTIVE_LABELS[contract.objective] : 'Sem objetivo'}</span>
        <button type="button" aria-label={`Editar ${contract.name}`} onClick={() => setEditing(true)} className="rounded-md p-1.5 text-ink-muted hover:bg-surface-sunken hover:text-ink">
          <Pencil size={15} />
        </button>
      </li>
    )
  }

  return (
    <li className="flex flex-col gap-3 rounded-xl bg-surface-sunken/60 p-4 text-sm">
      <p className="font-semibold">
        {contract.name} <span className="font-normal text-ink-muted">· {contract.symbol}</span>
      </p>
      <div className="grid gap-3 md:grid-cols-4">
        <Field label="Nome">
          <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label="Emissor">
          <Input value={form.issuer} onChange={(e) => setForm({ ...form, issuer: e.target.value })} />
        </Field>
        <Field label="Indexador">
          <Select value={form.indexer} onChange={(e) => setForm({ ...form, indexer: e.target.value as FixedIncomeContract['indexer'] })}>
            {FIXED_INCOME_INDEXERS.map((i) => (
              <option key={i} value={i}>
                {FIXED_INCOME_INDEXER_LABELS[i]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={rateLabel} hint="Recalcula o histórico">
          <Input inputMode="decimal" value={form.ratePct} onChange={(e) => setForm({ ...form, ratePct: e.target.value })} />
        </Field>
        <Field label="Aplicação">
          <Input type="date" value={form.issueDate} onChange={(e) => setForm({ ...form, issueDate: e.target.value })} />
        </Field>
        <Field label="Vencimento">
          <Input type="date" value={form.maturity} onChange={(e) => setForm({ ...form, maturity: e.target.value })} />
        </Field>
        <Field label="Objetivo">
          <Select value={form.objective} onChange={(e) => setForm({ ...form, objective: e.target.value as Objective })}>
            {OBJECTIVES.map((o) => (
              <option key={o} value={o}>
                {OBJECTIVE_LABELS[o]}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex items-end gap-4 pb-2">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={form.dailyLiquidity} onChange={(e) => setForm({ ...form, dailyLiquidity: e.target.checked })} /> Liquidez diária
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={form.fgc} onChange={(e) => setForm({ ...form, fgc: e.target.checked })} /> FGC
          </label>
        </div>
      </div>
      {error ? <span className="text-negative">{error}</span> : null}
      <div className="flex gap-2">
        <Button type="button" disabled={busy} onClick={() => void save()}>
          {busy ? 'Salvando e recalculando…' : 'Salvar'}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
          Cancelar
        </Button>
      </div>
    </li>
  )
}

export default function RegistryPage() {
  const [data, setData] = useState<{ assets: Asset[]; contracts: FixedIncomeContract[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const load = useCallback(async () => {
    try {
      const body = await api<{ assets: Asset[]; contracts: FixedIncomeContract[] }>('/api/investimentos/registry')
      setData(body)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const onSaved = () => {
    setSaved(true)
    void load()
    setTimeout(() => setSaved(false), 3000)
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <PageHeader
        title="Cadastro"
        description="Metas, ativos e contratos de renda fixa. Ativo e contrato novos entram pela tela Operações, junto da primeira compra."
        action={
          saved ? (
            <span className="inline-flex items-center gap-1.5 text-sm text-positive">
              <Check size={15} /> Salvo e recalculado
            </span>
          ) : undefined
        }
      />
      {error ? (
        <Banner tone="error">
          <X size={14} className="inline" /> {error}
        </Banner>
      ) : null}
      <TargetsCard />
      <Card title="Ativos" description="Ticker e classe não mudam: são a chave das operações.">
        {!data ? (
          <p className="text-sm text-ink-muted">Carregando…</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {[...data.assets]
              .sort((a, b) => a.symbol.localeCompare(b.symbol))
              .map((a) => (
                <AssetRow key={`${a.symbol}-${a.exchange}-${a.name}-${a.objective}-${a.broker}`} asset={a} onSaved={onSaved} />
              ))}
          </ul>
        )}
      </Card>
      <Card title="Contratos de renda fixa">
        {!data ? (
          <p className="text-sm text-ink-muted">Carregando…</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {data.contracts.map((c) => (
              <ContractRow key={`${c.symbol}-${c.rate}-${c.indexer}-${c.name}-${c.objective}`} contract={c} onSaved={onSaved} />
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
