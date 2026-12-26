import { eq, sql } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { ensureUser, inTransaction, readFinance, saveAccounts, saveCategories, saveRecurrences, saveTransactions } from '@/db/finance'
import { readHistory } from '@/db/history'
import { readInvestments, saveAssets, saveContracts, saveLegacyHistory, saveTargets, saveTrades } from '@/db/investments'
import { recurrences, transactions, userSettings } from '@/db/schema'
import type { Transaction } from '@/domain/types'
import { loadPortfolio as loadPortfolioDb } from '@/investments/data/load'
import { explainSheetsError } from '@/investments/sheets/client'
import { loadPortfolio as loadPortfolioSheet } from '@/investments/sheets/portfolio'
import { readPerformanceSeries, readPortfolioData } from '@/investments/sheets/repositories'
import { PRIVACY_MODE_KEY, SHEET as INV_SHEET, ref as invRef } from '@/investments/sheets/schema'
import { runCatchUp, type CatchUpReport } from '@/server/catch-up'
import type { SheetsContext } from '@/sheets/client'
import { decodeTransaction } from '@/sheets/codec'
import { readAll, type SheetData } from '@/sheets/repositories'
import { TRANSACTIONS_SHEET, columnIndex, ref } from '@/sheets/schema'
import type { MarketDeps } from '@/market/sync'
import { compareFinance, compareHistory, compareInvestments, comparePositions, type Check } from './compare'

/**
 * Importação ÚNICA das duas planilhas para o banco (fase 4 do plano). Só LÊ as
 * planilhas — nunca escreve nelas — e termina com o relatório de conferência.
 * Some na fase 7, junto com o código das planilhas (fica na tag git).
 */

export interface ImportSummary {
  finance: { accounts: number; categories: number; transactions: number; deletedTransactions: number; recurrences: number; issues: SheetData['issues'] }
  investments: { assets: number; contracts: number; trades: number; legacyHistory: number }
  catchUp: CatchUpReport
  checks: Check[]
}

/**
 * Linhas EXCLUÍDAS de Lançamentos (o `readAll` as descarta). Vêm para o banco
 * como excluídas: senão a recuperação recriaria ocorrências de recorrência
 * que a pessoa apagou.
 */
async function readDeletedTransactions(ctx: SheetsContext, data: SheetData): Promise<Transaction[]> {
  const res = await ctx.api.spreadsheets.values.get({
    spreadsheetId: ctx.spreadsheetId,
    range: ref(TRANSACTIONS_SHEET.title, 'A2:Z'),
    valueRenderOption: 'UNFORMATTED_VALUE',
    dateTimeRenderOption: 'SERIAL_NUMBER',
  })
  const deletedCol = columnIndex(TRANSACTIONS_SHEET, 'deleted')
  const out: Transaction[] = []
  for (const row of (res.data.values ?? []) as unknown[][]) {
    const flag = row[deletedCol]
    if (!(flag === true || String(flag).toUpperCase() === 'TRUE' || String(flag).toUpperCase() === 'VERDADEIRO')) continue
    const copy = [...row]
    copy[deletedCol] = false
    const decoded = decodeTransaction(copy, { accounts: data.accounts, categories: data.categories })
    if (decoded.value) out.push(decoded.value)
  }
  return out
}

async function readInvestmentSettings(ctx: SheetsContext): Promise<Map<string, string>> {
  const res = await ctx.api.spreadsheets.values.get({ spreadsheetId: ctx.spreadsheetId, range: invRef(INV_SHEET.config, 'A2:B') }).catch((e: unknown) => {
    throw new Error(explainSheetsError(e))
  })
  const out = new Map<string, string>()
  for (const row of (res.data.values ?? []) as unknown[][]) {
    const key = String(row[0] ?? '').trim()
    if (key === PRIVACY_MODE_KEY) out.set('privacy_mode', String(row[1] ?? '').toUpperCase() === 'TRUE' || String(row[1] ?? '').toUpperCase() === 'VERDADEIRO' ? 'true' : 'false')
  }
  return out
}

export async function importFromSheets(
  db: Db,
  user: { sub: string; email: string },
  sheets: { finance: SheetsContext | null; investments: SheetsContext | null },
  options: { today: string; market?: MarketDeps },
): Promise<ImportSummary> {
  const userId = user.sub
  await ensureUser(db, { id: userId, email: user.email })
  const at = new Date().toISOString()
  const checks: Check[] = []
  const summary: ImportSummary = {
    finance: { accounts: 0, categories: 0, transactions: 0, deletedTransactions: 0, recurrences: 0, issues: [] },
    investments: { assets: 0, contracts: 0, trades: 0, legacyHistory: 0 },
    catchUp: { today: options.today, recurrences: 0, market: null, history: null, warnings: [] },
    checks,
  }

  // --- Finanças -------------------------------------------------------------
  let financeSheet: SheetData | null = null
  if (sheets.finance) {
    financeSheet = await readAll(sheets.finance)
    const deleted = await readDeletedTransactions(sheets.finance, financeSheet)
    const data = financeSheet
    await inTransaction(db, async (tx) => {
      await saveAccounts(tx, userId, data.accounts, data.archivedAccountIds, at)
      await saveCategories(tx, userId, data.categories, data.archivedCategoryIds, at)
      await saveRecurrences(tx, userId, data.recurrences, data.inactiveRecurrenceIds, at)
      await saveTransactions(tx, userId, data.transactions, at)
      const live = new Set(data.transactions.map((t) => t.id))
      const gone = deleted.filter((t) => !live.has(t.id))
      await saveTransactions(tx, userId, gone, at)
      for (const t of gone) await tx.update(transactions).set({ deletedAt: at }).where(sql`${transactions.userId} = ${userId} AND ${transactions.id} = ${t.id}`)
      // Carimbo original da planilha: a primeira edição pelo app não acusa conflito à toa.
      for (const [id, stamp] of data.stamps) {
        await tx.update(transactions).set({ updatedAt: stamp }).where(sql`${transactions.userId} = ${userId} AND ${transactions.id} = ${id}`)
        await tx.update(recurrences).set({ updatedAt: stamp }).where(sql`${recurrences.userId} = ${userId} AND ${recurrences.id} = ${id}`)
      }
    })
    summary.finance = {
      accounts: data.accounts.length,
      categories: data.categories.length,
      transactions: data.transactions.length,
      deletedTransactions: deleted.length,
      recurrences: data.recurrences.length,
      issues: data.issues,
    }
    checks.push({
      label: 'Linhas ilegíveis na planilha de finanças',
      ok: data.issues.length === 0,
      blocking: true,
      detail: data.issues.length === 0 ? 'nenhuma' : data.issues.slice(0, 5).map((i) => `${i.sheet} linha ${i.row}: ${i.messages.join('; ')}`).join(' | '),
    })
  }

  // --- Investimentos --------------------------------------------------------
  let invSheet: Awaited<ReturnType<typeof readPortfolioData>> | null = null
  let legacy: { date: string; totalBRL: number }[] = []
  if (sheets.investments) {
    invSheet = await readPortfolioData(sheets.investments)
    const series = await readPerformanceSeries(sheets.investments)
    const settings = await readInvestmentSettings(sheets.investments)
    const data = invSheet
    const parts = new Map<string, Record<string, number>>()
    for (const [key, points] of Object.entries(series.categories)) {
      for (const p of points) parts.set(p.date, { ...(parts.get(p.date) ?? {}), [key]: p.totalBRL })
    }
    legacy = series.history
    await inTransaction(db, async (tx) => {
      await saveAssets(tx, userId, data.assets, at)
      await saveContracts(tx, userId, data.contracts, at)
      await saveTrades(tx, userId, data.trades, at)
      await saveTargets(tx, userId, 'class', data.targets)
      await saveTargets(tx, userId, 'objective', data.objectiveTargets)
      await saveLegacyHistory(tx, userId, series.history.map((h) => ({ date: h.date, totalBRL: h.totalBRL, parts: parts.get(h.date) ?? {} })))
      for (const [key, value] of settings) {
        await tx.insert(userSettings).values({ userId, key, value }).onConflictDoUpdate({ target: [userSettings.userId, userSettings.key], set: { value } })
      }
    })
    summary.investments = { assets: data.assets.length, contracts: data.contracts.length, trades: data.trades.length, legacyHistory: series.history.length }
  }

  // --- Recuperação: mercado e histórico do zero -------------------------------
  // A importação recalcula o histórico inteiro (limpa o marcador).
  await db.run(sql`DELETE FROM job_state WHERE user_id = ${userId}`)
  summary.catchUp = await runCatchUp(db, userId, options.market ?? {})

  // --- Conferência ----------------------------------------------------------
  if (financeSheet) checks.push(...compareFinance(financeSheet, await readFinance(db, userId), options.today))
  if (invSheet && sheets.investments) {
    const dbInv = await readInvestments(db, userId)
    checks.push(...compareInvestments(invSheet, dbInv))
    const [sheetPortfolio, dbPortfolio] = await Promise.all([loadPortfolioSheet(sheets.investments), loadPortfolioDb(db, userId, options.today)])
    checks.push(...comparePositions(sheetPortfolio.positions, dbPortfolio.positions))
    const { history } = await readHistory(db, userId)
    checks.push(compareHistory(legacy, new Map(history.map((h) => [h.date, h.totalBRL]))))
  }
  return summary
}

export function blockingFailures(checks: readonly Check[]): Check[] {
  return checks.filter((c) => c.blocking && !c.ok)
}

/** Quantos lançamentos a pessoa já tem no banco (para não importar por cima sem querer). */
export async function existingTransactions(db: Db, userId: string): Promise<number> {
  const [row] = await db.select({ n: sql<number>`count(*)` }).from(transactions).where(eq(transactions.userId, userId))
  return Number(row?.n ?? 0)
}
