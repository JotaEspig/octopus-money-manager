import { and, eq, isNull, sql } from 'drizzle-orm'
import type { Asset, AssetClass, FixedIncomeContract, Objective, Trade } from '@/investments/domain/types'
import type { Db } from './client'
import { allocationTargets, fixedIncomeTerms, instruments, legacyHistory, trades } from './schema'

/**
 * Investimentos no banco, nos tipos do domínio (`src/investments/domain/`).
 *
 * O que NÃO vem daqui: cotação de hoje, câmbio e o valor marcado na curva da
 * renda fixa (`FixedIncomeContract.marketValue`). Na planilha eram células
 * escritas por fórmula e Apps Script; no banco saem dos dados de mercado + o
 * domínio (fases 2 e 3 do plano). Aqui `marketValue` volta 0.
 */

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type Conn = Db | Tx

export interface InvestmentsData {
  trades: Trade[]
  assets: Asset[]
  contracts: FixedIncomeContract[]
  targets: Map<AssetClass, number>
  objectiveTargets: Map<Objective, number>
}

export async function readInvestments(db: Db, userId: string): Promise<InvestmentsData> {
  const [instrumentRows, termRows, tradeRows, targetRows] = await Promise.all([
    db.select().from(instruments).where(eq(instruments.userId, userId)),
    db.select().from(fixedIncomeTerms).where(eq(fixedIncomeTerms.userId, userId)),
    db
      .select()
      .from(trades)
      .where(and(eq(trades.userId, userId), isNull(trades.deletedAt)))
      .orderBy(trades.date, trades.createdAt),
    db.select().from(allocationTargets).where(eq(allocationTargets.userId, userId)),
  ])

  const terms = new Map(termRows.map((t) => [t.symbol, t]))
  const assets: Asset[] = []
  const contracts: FixedIncomeContract[] = []
  for (const r of instrumentRows) {
    if (r.kind === 'fixed_income') {
      const t = terms.get(r.symbol)
      if (!t) continue
      contracts.push({
        symbol: r.symbol,
        name: r.name,
        issuer: t.issuer,
        indexer: t.indexer as FixedIncomeContract['indexer'],
        rate: t.rate,
        issueDate: t.issueDate,
        maturity: t.maturity ?? '',
        dailyLiquidity: t.dailyLiquidity,
        fgc: t.fgc,
        marketValue: 0,
        objective: r.objective as FixedIncomeContract['objective'],
      })
    } else {
      assets.push({
        symbol: r.symbol,
        name: r.name,
        assetClass: r.assetClass as AssetClass,
        currency: r.currency as Asset['currency'],
        objective: r.objective as Asset['objective'],
        exchange: r.exchange as Asset['exchange'],
      })
    }
  }

  return {
    trades: tradeRows.map((r) => ({
      id: r.id,
      date: r.date,
      kind: r.kind as Trade['kind'],
      symbol: r.symbol,
      quantity: r.quantity,
      unitPrice: r.unitPrice,
      currency: r.currency as Trade['currency'],
      fees: r.fees,
      fxRate: r.fxRate,
      note: r.note,
      accountId: r.accountId,
    })),
    assets,
    contracts,
    targets: new Map(targetRows.filter((r) => r.dimension === 'class').map((r) => [r.key as AssetClass, r.target])),
    objectiveTargets: new Map(targetRows.filter((r) => r.dimension === 'objective').map((r) => [r.key as Objective, r.target])),
  }
}

const instrumentSet = {
  kind: sql`excluded.kind`,
  name: sql`excluded.name`,
  assetClass: sql`excluded.asset_class`,
  currency: sql`excluded.currency`,
  exchange: sql`excluded.exchange`,
  // `broker` é legado: o upsert não mexe (ver `instruments.broker` em schema.ts).
  objective: sql`excluded.objective`,
  updatedAt: sql`excluded.updated_at`,
}

export async function saveAssets(db: Conn, userId: string, list: readonly Asset[], at: string): Promise<void> {
  if (list.length === 0) return
  await db
    .insert(instruments)
    .values(
      list.map((a) => ({
        userId,
        symbol: a.symbol,
        kind: 'listed',
        name: a.name,
        assetClass: a.assetClass,
        currency: a.currency,
        exchange: a.exchange,
        objective: a.objective,
        updatedAt: at,
      })),
    )
    .onConflictDoUpdate({ target: [instruments.userId, instruments.symbol], set: instrumentSet })
}

export async function saveContracts(db: Conn, userId: string, list: readonly FixedIncomeContract[], at: string): Promise<void> {
  if (list.length === 0) return
  await db
    .insert(instruments)
    .values(
      list.map((c) => ({
        userId,
        symbol: c.symbol,
        kind: 'fixed_income',
        name: c.name,
        assetClass: 'fixed_income',
        currency: 'BRL',
        exchange: '',
        objective: c.objective,
        updatedAt: at,
      })),
    )
    .onConflictDoUpdate({ target: [instruments.userId, instruments.symbol], set: instrumentSet })
  await db
    .insert(fixedIncomeTerms)
    .values(
      list.map((c) => ({
        userId,
        symbol: c.symbol,
        issuer: c.issuer,
        indexer: c.indexer,
        rate: c.rate,
        issueDate: c.issueDate,
        maturity: c.maturity || null,
        dailyLiquidity: c.dailyLiquidity,
        fgc: c.fgc,
      })),
    )
    .onConflictDoUpdate({
      target: [fixedIncomeTerms.userId, fixedIncomeTerms.symbol],
      set: {
        issuer: sql`excluded.issuer`,
        indexer: sql`excluded.indexer`,
        rate: sql`excluded.rate`,
        issueDate: sql`excluded.issue_date`,
        maturity: sql`excluded.maturity`,
        dailyLiquidity: sql`excluded.daily_liquidity`,
        fgc: sql`excluded.fgc`,
      },
    })
}

export async function saveTrades(db: Conn, userId: string, list: readonly Trade[], at: string): Promise<void> {
  if (list.length === 0) return
  await db
    .insert(trades)
    .values(
      list.map((t) => ({
        userId,
        id: t.id,
        date: t.date,
        kind: t.kind,
        symbol: t.symbol,
        quantity: t.quantity,
        unitPrice: t.unitPrice,
        currency: t.currency,
        fees: t.fees,
        fxRate: t.fxRate,
        note: t.note,
        accountId: t.accountId,
        updatedAt: at,
      })),
    )
    .onConflictDoUpdate({
      target: [trades.userId, trades.id],
      set: {
        date: sql`excluded.date`,
        kind: sql`excluded.kind`,
        symbol: sql`excluded.symbol`,
        quantity: sql`excluded.quantity`,
        unitPrice: sql`excluded.unit_price`,
        currency: sql`excluded.currency`,
        fees: sql`excluded.fees`,
        fxRate: sql`excluded.fx_rate`,
        note: sql`excluded.note`,
        accountId: sql`excluded.account_id`,
        updatedAt: sql`excluded.updated_at`,
        deletedAt: sql`NULL`,
      },
    })
}

/** "Desfazer" da tela de operações — lógica, como em finanças. `false` se não existia. */
export async function deleteTrade(db: Conn, userId: string, id: string, at: string): Promise<boolean> {
  const res = await db
    .update(trades)
    .set({ deletedAt: at, updatedAt: at })
    .where(and(eq(trades.userId, userId), eq(trades.id, id), isNull(trades.deletedAt)))
    .returning({ id: trades.id })
  return res.length > 0
}

/** Substitui as metas de uma dimensão inteira (o que não vier some). */
export async function saveTargets(db: Conn, userId: string, dimension: 'class' | 'objective', targets: ReadonlyMap<string, number>): Promise<void> {
  await db.delete(allocationTargets).where(and(eq(allocationTargets.userId, userId), eq(allocationTargets.dimension, dimension)))
  const rows = [...targets].map(([key, target]) => ({ userId, dimension, key, target }))
  if (rows.length > 0) await db.insert(allocationTargets).values(rows)
}

/** A aba Histórico da planilha, como estava (auditoria). Regravar substitui a data. */
export async function saveLegacyHistory(
  db: Conn,
  userId: string,
  rows: readonly { date: string; totalBRL: number; parts: Record<string, number> }[],
): Promise<void> {
  if (rows.length === 0) return
  await db
    .insert(legacyHistory)
    .values(rows.map((r) => ({ userId, date: r.date, totalBrl: r.totalBRL, parts: r.parts })))
    .onConflictDoUpdate({ target: [legacyHistory.userId, legacyHistory.date], set: { totalBrl: sql`excluded.total_brl`, parts: sql`excluded.parts` } })
}

export async function readLegacyHistory(db: Db, userId: string): Promise<{ date: string; totalBRL: number; parts: Record<string, number> }[]> {
  const rows = await db.select().from(legacyHistory).where(eq(legacyHistory.userId, userId)).orderBy(legacyHistory.date)
  return rows.map((r) => ({ date: r.date, totalBRL: r.totalBrl, parts: r.parts }))
}
