import { and, eq, min } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { inTransaction, readFinance, saveRecurrences, saveTransactions } from '@/db/finance'
import { readJob, replaceSnapshots, writeJob } from '@/db/history'
import { portfolioSnapshots, trades, transactions, users } from '@/db/schema'
import { dueOccurrences } from '@/domain/recurrences'
import { loadValuationInput } from '@/investments/data/load'
import { dailyValues } from '@/investments/domain/valuation'
import { localDate } from '@/market/http'
import { syncMarketForUser, type MarketDeps, type SyncReport } from '@/market/sync'

/**
 * Recuperação ao abrir (`docs/plano-migracao-banco.md`). Nada roda com o app
 * fechado; ao abrir, isto põe tudo em dia, na ordem:
 *
 * 1. recorrências de finanças vencidas até hoje;
 * 2. dados de mercado que faltam (`src/market/sync.ts`);
 * 3. histórico diário do patrimônio, de onde estava (ou de onde algo
 *    retroativo o sujou — `markHistoryDirty`) até hoje.
 *
 * Rodar duas vezes dá o mesmo resultado; se falhar no meio, o marcador não
 * anda e a próxima vez termina o serviço.
 */

export interface CatchUpReport {
  today: string
  recurrences: number
  market: SyncReport | null
  history: { from: string; to: string; days: number } | null
  warnings: string[]
}

async function todayFor(db: Db, userId: string, now: Date): Promise<string> {
  const [user] = await db.select({ tz: users.timeZone }).from(users).where(eq(users.id, userId))
  return localDate(Math.floor(now.getTime() / 1000), user?.tz ?? 'America/Sao_Paulo')
}

/** 1. Recorrências: gera as ocorrências vencidas e avança as regras. */
export async function catchUpRecurrences(db: Db, userId: string, today: string): Promise<number> {
  const data = await readFinance(db, userId)
  // Todos os IDs, inclusive excluídos: ocorrência apagada não volta.
  const ids = await db.select({ id: transactions.id }).from(transactions).where(eq(transactions.userId, userId))
  const due = dueOccurrences(data.recurrences, data.inactiveRecurrenceIds, new Set(ids.map((r) => r.id)), today)
  if (due.transactions.length > 0 || due.updates.length > 0) {
    const at = new Date().toISOString()
    const inactive = new Set(data.inactiveRecurrenceIds)
    for (const u of due.updates) if (!u.active) inactive.add(u.recurrence.id)
    await inTransaction(db, async (tx) => {
      await saveTransactions(tx, userId, due.transactions, at)
      await saveRecurrences(tx, userId, due.updates.map((u) => u.recurrence), inactive, at)
    })
  }
  await writeJob(db, userId, 'recurrences', { doneUntil: today, lastRunAt: new Date().toISOString(), lastError: null })
  return due.transactions.length
}

/** 3. Histórico: recalcula do ponto sujo (ou do último calculado) até hoje. */
export async function catchUpHistory(db: Db, userId: string, today: string): Promise<CatchUpReport['history']> {
  const [first] = await db
    .select({ d: min(trades.date) })
    .from(trades)
    .where(eq(trades.userId, userId))
  const firstTrade = first?.d ?? null
  if (!firstTrade) return null

  const job = await readJob(db, userId, 'history')
  // O último dia calculado é refeito: o pregão dele podia estar aberto.
  let from = job.doneUntil ?? firstTrade
  if (job.dirtyFrom && job.dirtyFrom < from) from = job.dirtyFrom
  // Pontos com IPCA projetado são refeitos quando o mês sai.
  const [provisional] = await db
    .select({ d: min(portfolioSnapshots.date) })
    .from(portfolioSnapshots)
    .where(and(eq(portfolioSnapshots.userId, userId), eq(portfolioSnapshots.provisional, true)))
  if (provisional?.d && provisional.d < from) from = provisional.d
  if (from < firstTrade) from = firstTrade

  const input = await loadValuationInput(db, userId)
  const days = dailyValues(input, from, today)
  await replaceSnapshots(db, userId, from, days)
  await writeJob(db, userId, 'history', { doneUntil: today, dirtyFrom: null, lastRunAt: new Date().toISOString(), lastError: null })
  return { from, to: today, days: days.length }
}

export async function runCatchUp(db: Db, userId: string, deps: MarketDeps = {}): Promise<CatchUpReport> {
  const now = deps.now ?? new Date()
  const today = await todayFor(db, userId, now)
  const report: CatchUpReport = { today, recurrences: 0, market: null, history: null, warnings: [] }

  try {
    report.recurrences = await catchUpRecurrences(db, userId, today)
  } catch (error) {
    report.warnings.push(`Recorrências: ${message(error)}`)
    await writeJob(db, userId, 'recurrences', { lastError: message(error) })
  }

  try {
    report.market = await syncMarketForUser(db, userId, { ...deps, now })
    report.warnings.push(...report.market.warnings)
    await writeJob(db, userId, 'market', { doneUntil: today, lastRunAt: now.toISOString(), lastError: null })
  } catch (error) {
    // Sem internet o app segue com o que tem: o histórico sai estimado e refaz depois.
    report.warnings.push(`Cotações: ${message(error)}`)
  }

  try {
    report.history = await catchUpHistory(db, userId, today)
  } catch (error) {
    report.warnings.push(`Histórico: ${message(error)}`)
    await writeJob(db, userId, 'history', { lastError: message(error) })
  }
  return report
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

// ---------------------------------------------------------------------------
// Uma vez por dia por usuário (e de novo se algo sujou o histórico)

const g = globalThis as typeof globalThis & { __octopusCatchUp?: Map<string, Promise<CatchUpReport>> }
const inflight = (g.__octopusCatchUp ??= new Map())

/** Já está tudo em dia hoje? Leitura barata, sem rede. */
export async function isCaughtUp(db: Db, userId: string, today: string): Promise<boolean> {
  const [rec, market, history] = await Promise.all([readJob(db, userId, 'recurrences'), readJob(db, userId, 'market'), readJob(db, userId, 'history')])
  return rec.doneUntil === today && market.doneUntil === today && history.doneUntil === today && !history.dirtyFrom
}

/**
 * Garante a recuperação antes de responder. Chamadas simultâneas do mesmo
 * usuário esperam a mesma execução; já em dia, não faz nada.
 */
export async function ensureCaughtUp(db: Db, userId: string, deps: MarketDeps = {}): Promise<CatchUpReport | null> {
  const running = inflight.get(userId)
  if (running) return running
  const today = await todayFor(db, userId, deps.now ?? new Date())
  if (await isCaughtUp(db, userId, today)) return null
  const job = runCatchUp(db, userId, deps).finally(() => inflight.delete(userId))
  inflight.set(userId, job)
  return job
}

/** Depois de gravar algo retroativo: só o histórico, sem rede (preços já existem até hoje). */
export async function refreshHistory(db: Db, userId: string): Promise<void> {
  const today = await todayFor(db, userId, new Date())
  await catchUpHistory(db, userId, today)
}
