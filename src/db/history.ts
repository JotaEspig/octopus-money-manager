import { and, eq, gte, sql } from 'drizzle-orm'
import type { HistoryPoint } from '@/investments/domain/performance'
import type { DayValue } from '@/investments/domain/valuation'
import type { Db } from './client'
import { jobState, portfolioSnapshotParts, portfolioSnapshots } from './schema'

/**
 * Histórico diário do patrimônio (CACHE recalculável) e o marcador da
 * recuperação ao abrir (`job_state`).
 */

/** `market`: dados de mercado buscados (o `done_until` diz até quando). */
export type Job = 'recurrences' | 'market' | 'history'

export interface JobStateRow {
  doneUntil: string | null
  dirtyFrom: string | null
  lastRunAt: string | null
  lastError: string | null
}

export async function readJob(db: Db, userId: string, job: Job): Promise<JobStateRow> {
  const [row] = await db.select().from(jobState).where(and(eq(jobState.userId, userId), eq(jobState.job, job)))
  return { doneUntil: row?.doneUntil ?? null, dirtyFrom: row?.dirtyFrom ?? null, lastRunAt: row?.lastRunAt ?? null, lastError: row?.lastError ?? null }
}

export async function writeJob(db: Db, userId: string, job: Job, values: Partial<JobStateRow>): Promise<void> {
  await db
    .insert(jobState)
    .values({ userId, job, ...values })
    .onConflictDoUpdate({ target: [jobState.userId, jobState.job], set: values })
}

/** Algo mudou a partir de `date` (operação retroativa, IPCA publicado): o histórico refaz dali. */
export async function markHistoryDirty(db: Db, userId: string, date: string): Promise<void> {
  await db
    .insert(jobState)
    .values({ userId, job: 'history', dirtyFrom: date })
    .onConflictDoUpdate({
      target: [jobState.userId, jobState.job],
      set: { dirtyFrom: sql`CASE WHEN ${jobState.dirtyFrom} IS NULL OR ${jobState.dirtyFrom} > excluded.dirty_from THEN excluded.dirty_from ELSE ${jobState.dirtyFrom} END` },
    })
}

/** Substitui os pontos de `from` em diante pelos recalculados. */
export async function replaceSnapshots(db: Db, userId: string, from: string, days: readonly DayValue[]): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(portfolioSnapshots).where(and(eq(portfolioSnapshots.userId, userId), gte(portfolioSnapshots.date, from)))
    for (let i = 0; i < days.length; i += 200) {
      const chunk = days.slice(i, i + 200)
      await tx.insert(portfolioSnapshots).values(chunk.map((d) => ({ userId, date: d.date, totalBrl: d.totalBRL, estimated: d.estimated, provisional: d.provisional })))
      const parts = chunk.flatMap((d) => [
        ...Object.entries(d.byClass).map(([key, valueBrl]) => ({ userId, date: d.date, dimension: 'class', key, valueBrl: valueBrl ?? 0 })),
        ...Object.entries(d.byObjective).map(([key, valueBrl]) => ({ userId, date: d.date, dimension: 'objective', key, valueBrl: valueBrl ?? 0 })),
      ])
      for (let j = 0; j < parts.length; j += 300) await tx.insert(portfolioSnapshotParts).values(parts.slice(j, j + 300))
    }
  })
}

/**
 * O histórico no formato que `src/investments/domain/performance.ts` consome:
 * total e uma série por categoria (`<classe>` e `goal_<objetivo>`, como as
 * colunas da aba Histórico). Só dias com patrimônio (zero = antes da 1ª compra).
 */
export async function readHistory(db: Db, userId: string): Promise<{ history: HistoryPoint[]; categories: Record<string, HistoryPoint[]> }> {
  const [snaps, parts] = await Promise.all([
    db.select().from(portfolioSnapshots).where(eq(portfolioSnapshots.userId, userId)).orderBy(portfolioSnapshots.date),
    db.select().from(portfolioSnapshotParts).where(eq(portfolioSnapshotParts.userId, userId)).orderBy(portfolioSnapshotParts.date),
  ])
  const history = snaps.filter((s) => s.totalBrl > 0).map((s) => ({ date: s.date, totalBRL: s.totalBrl }))
  const categories: Record<string, HistoryPoint[]> = {}
  for (const p of parts) {
    const key = p.dimension === 'objective' ? `goal_${p.key}` : p.key
    ;(categories[key] ??= []).push({ date: p.date, totalBRL: p.valueBrl })
  }
  return { history, categories }
}

/** Primeiro dia do histórico guardado (para saber se o cálculo já começou). */
export async function snapshotCount(db: Db, userId: string): Promise<number> {
  const [row] = await db.select({ n: sql<number>`count(*)` }).from(portfolioSnapshots).where(eq(portfolioSnapshots.userId, userId))
  return Number(row?.n ?? 0)
}
