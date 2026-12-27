import { eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { accounts } from '@/db/schema'
import { readHistory } from '@/db/history'
import { readInvestments } from '@/db/investments'
import { ASSET_CLASS_LABELS, OBJECTIVE_LABELS, TRADE_KIND_LABELS } from '@/investments/domain/types'
import { loadPortfolio } from './load'

/**
 * Exportação dos investimentos a partir do banco: uma tabela por assunto (CSV
 * abre uma de cada vez no Excel) e o JSON com todas.
 */

export interface ExportTable {
  /** Nome de arquivo e do seletor. */
  title: string
  headers: string[]
  rows: Record<string, string | number | boolean | null>[]
}

export const EXPORT_FORMAT = 'octopus-carteira-export'
export const EXPORT_FORMAT_VERSION = 3

export async function exportTables(db: Db, userId: string, today: string): Promise<ExportTable[]> {
  const [data, { positions }, { history }, accountRows] = await Promise.all([
    readInvestments(db, userId),
    loadPortfolio(db, userId, today),
    readHistory(db, userId),
    db.select({ id: accounts.id, name: accounts.name }).from(accounts).where(eq(accounts.userId, userId)),
  ])
  const accountName = new Map(accountRows.map((a) => [a.id, a.name.trim()]))
  const nameOf = (id: string | null) => (id ? (accountName.get(id) ?? '') : '')
  // Corretora do ativo = as contas das operações dele (um ativo pode estar em duas).
  const brokersOf = (symbol: string) => [...new Set(data.trades.filter((t) => t.symbol === symbol && t.accountId).map((t) => nameOf(t.accountId)))].join(', ')
  return [
    {
      title: 'Operações',
      headers: ['ID', 'Data', 'Tipo', 'Ativo', 'Quantidade', 'Preço unitário', 'Moeda', 'Taxas', 'Câmbio', 'Conta', 'Observação'],
      rows: data.trades.map((t) => ({ ID: t.id, Data: t.date, Tipo: TRADE_KIND_LABELS[t.kind], Ativo: t.symbol, Quantidade: t.quantity, 'Preço unitário': t.unitPrice, Moeda: t.currency, Taxas: t.fees, Câmbio: t.fxRate, Conta: nameOf(t.accountId), Observação: t.note })),
    },
    {
      title: 'Ativos',
      headers: ['Ativo', 'Nome', 'Classe', 'Moeda', 'Corretora', 'Objetivo', 'Bolsa'],
      rows: data.assets.map((a) => ({ Ativo: a.symbol, Nome: a.name, Classe: ASSET_CLASS_LABELS[a.assetClass], Moeda: a.currency, Corretora: brokersOf(a.symbol), Objetivo: a.objective ? OBJECTIVE_LABELS[a.objective] : '', Bolsa: a.exchange })),
    },
    {
      title: 'Contratos RF',
      headers: ['ID', 'Nome', 'Emissor', 'Indexador', 'Taxa', 'Aplicação', 'Vencimento', 'Liquidez diária', 'FGC', 'Objetivo'],
      rows: data.contracts.map((c) => ({ ID: c.symbol, Nome: c.name, Emissor: c.issuer, Indexador: c.indexer, Taxa: c.rate, Aplicação: c.issueDate, Vencimento: c.maturity, 'Liquidez diária': c.dailyLiquidity, FGC: c.fgc, Objetivo: c.objective ? OBJECTIVE_LABELS[c.objective] : '' })),
    },
    {
      title: 'Posições',
      headers: ['Ativo', 'Classe', 'Quantidade', 'Preço médio', 'Cotação', 'Moeda', 'Valor (R$)', 'Rendimento (R$)', 'Rendimento %'],
      rows: positions.map((p) => ({ Ativo: p.symbol, Classe: ASSET_CLASS_LABELS[p.assetClass], Quantidade: p.quantity, 'Preço médio': p.avgPriceNative, Cotação: p.currentPrice, Moeda: p.currency, 'Valor (R$)': p.marketValueBRL, 'Rendimento (R$)': p.returnBRL.absolute, 'Rendimento %': p.returnBRL.percent })),
    },
    {
      title: 'Histórico',
      headers: ['Data', 'Patrimônio (R$)'],
      rows: history.map((h) => ({ Data: h.date, 'Patrimônio (R$)': h.totalBRL })),
    },
  ]
}

const csvField = (value: unknown): string => {
  if (value === null || value === undefined) return ''
  const text = String(value)
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

/** CSV com BOM (o Excel reconhece UTF-8) e CRLF. */
export function toCsv(table: ExportTable): string {
  const lines = [table.headers.map(csvField).join(',')]
  for (const row of table.rows) lines.push(table.headers.map((h) => csvField(row[h])).join(','))
  return `﻿${lines.join('\r\n')}\r\n`
}

/** Nome de arquivo seguro em qualquer sistema. */
export function safeFilename(base: string): string {
  return (
    base
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase() || 'export'
  )
}
