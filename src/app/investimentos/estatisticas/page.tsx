'use client'

import { useCallback, useEffect, useState } from 'react'
import { Banner } from '@/components/ui'
import { StatsView } from '@/investments/components/stats-view'
import type { InvestmentStats } from '@/investments/sheets/stats'
import { ApiError, api } from '@/lib/client-api'

/** Investimentos → Estatísticas. O cálculo vem pronto da rota; a tela só apresenta. */
export default function InvestmentStatsPage() {
  const [stats, setStats] = useState<InvestmentStats | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setStats(await api<InvestmentStats>('/api/investimentos/stats'))
      setError(null)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  if (!stats) {
    return loading ? (
      <p className="py-32 text-center text-sm text-ink-muted" role="status">
        Calculando a carteira…
      </p>
    ) : (
      <div className="mx-auto max-w-xl py-24">
        <Banner tone="error">
          <strong className="block">Não consegui ler a carteira.</strong>
          {error}
        </Banner>
      </div>
    )
  }
  return <StatsView stats={stats} loading={loading} onReload={() => void load()} />
}
