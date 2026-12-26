import { gunzipSync, gzipSync } from 'node:zlib'
import { eq, inArray, sql } from 'drizzle-orm'
import type { SQLiteTable } from 'drizzle-orm/sqlite-core'
import { z } from 'zod'
import type { Db } from '@/db/client'
import {
  accounts,
  allocationTargets,
  categories,
  cdiRates,
  fixedIncomeTerms,
  fxRates,
  instruments,
  ipcaRates,
  jobState,
  legacyHistory,
  marketPrices,
  marketSeries,
  marketSplits,
  portfolioSnapshotParts,
  portfolioSnapshots,
  recurrences,
  trades,
  transactionSources,
  transactionTags,
  transactions,
  userSettings,
  users,
} from '@/db/schema'

/**
 * O backup restaurável (`docs/plano-migracao-banco.md`, "Google Drive"):
 * TODAS as linhas do usuário, tabela por tabela, como estão no banco —
 * inclusive excluídas, arquivadas e carimbos de conflito — mais os dados de
 * mercado que a carteira dele usa (o histórico não depende do Yahoo existir).
 *
 * Fica de fora o que é recalculável: histórico diário e marcadores da
 * recuperação. Restaurar apaga e reescreve os dados do usuário numa transação
 * só; depois, a recuperação refaz o histórico.
 */

export const BACKUP_FORMAT = 'octopus-backup'
export const BACKUP_VERSION = 1

/** Tabelas do usuário, na ordem de INSERÇÃO (pais antes dos filhos). */
const USER_TABLES = {
  accounts,
  categories,
  recurrences,
  transactions,
  transactionTags,
  transactionSources,
  instruments,
  fixedIncomeTerms,
  trades,
  allocationTargets,
  userSettings,
  legacyHistory,
} satisfies Record<string, SQLiteTable & { userId: unknown }>

type UserTable = keyof typeof USER_TABLES
type Row = Record<string, unknown>

const MARKET_TABLES = { marketSeries, marketPrices, marketSplits, fxRates, cdiRates, ipcaRates }

export interface BackupDoc {
  format: typeof BACKUP_FORMAT
  version: number
  exportedAt: string
  user: { email: string; timeZone: string }
  tables: Record<UserTable, Row[]>
  market: Record<keyof typeof MARKET_TABLES, Row[]>
}

const rowsSchema = z.array(z.record(z.string(), z.unknown()))
const backupSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.number().int().min(1).max(BACKUP_VERSION),
  exportedAt: z.string(),
  user: z.object({ email: z.string(), timeZone: z.string() }),
  tables: z.object(Object.fromEntries(Object.keys(USER_TABLES).map((k) => [k, rowsSchema])) as Record<UserTable, typeof rowsSchema>),
  market: z.object(Object.fromEntries(Object.keys(MARKET_TABLES).map((k) => [k, rowsSchema])) as Record<keyof typeof MARKET_TABLES, typeof rowsSchema>),
})

export class BackupFormatError extends Error {
  override name = 'BackupFormatError'
}

export async function buildBackup(db: Db, userId: string): Promise<BackupDoc> {
  const [user] = await db.select().from(users).where(eq(users.id, userId))
  if (!user) throw new Error('Usuário não encontrado no banco.')

  const tables = {} as Record<UserTable, Row[]>
  for (const [name, table] of Object.entries(USER_TABLES) as [UserTable, (typeof USER_TABLES)[UserTable]][]) {
    // `userId` sai do arquivo: quem restaura é que é o dono.
    const rows = (await db.select().from(table).where(eq(table.userId, userId))) as Row[]
    tables[name] = rows.map(({ userId: _owner, ...rest }) => rest)
  }

  const seriesKeys = [...new Set(tables.instruments.map((i) => i.seriesKey).filter((k): k is string => typeof k === 'string'))]
  const series = seriesKeys.length ? await db.select().from(marketSeries).where(inArray(marketSeries.key, seriesKeys)) : []
  const currencies = [...new Set(series.map((s) => s.currency).filter((c) => c !== 'BRL'))]
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    user: { email: user.email, timeZone: user.timeZone },
    tables,
    market: {
      marketSeries: series,
      marketPrices: seriesKeys.length ? await db.select().from(marketPrices).where(inArray(marketPrices.seriesKey, seriesKeys)) : [],
      marketSplits: seriesKeys.length ? await db.select().from(marketSplits).where(inArray(marketSplits.seriesKey, seriesKeys)) : [],
      fxRates: currencies.length ? await db.select().from(fxRates).where(inArray(fxRates.currency, currencies)) : [],
      cdiRates: await db.select().from(cdiRates),
      ipcaRates: await db.select().from(ipcaRates),
    },
  }
}

export function encodeBackup(doc: BackupDoc): Buffer {
  return gzipSync(Buffer.from(JSON.stringify(doc), 'utf8'))
}

/** Lê um backup (`.json.gz` ou `.json`) e confere a forma. */
export function decodeBackup(bytes: Uint8Array): BackupDoc {
  let text: string
  try {
    text = (bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : Buffer.from(bytes)).toString('utf8')
  } catch {
    throw new BackupFormatError('O arquivo não é um backup do Octopus (não deu para descompactar).')
  }
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw new BackupFormatError('O arquivo não é um backup do Octopus (JSON inválido).')
  }
  const parsed = backupSchema.safeParse(json)
  if (!parsed.success) throw new BackupFormatError(`O arquivo não é um backup do Octopus válido: ${parsed.error.issues[0]?.message ?? ''}`)
  return parsed.data as BackupDoc
}

export interface BackupSummary {
  exportedAt: string
  accounts: number
  transactions: number
  trades: number
  firstDate: string | null
  lastDate: string | null
}

export function summarize(doc: BackupDoc): BackupSummary {
  const dates = [...doc.tables.transactions, ...doc.tables.trades].map((r) => String(r.date ?? '')).filter(Boolean).sort()
  return {
    exportedAt: doc.exportedAt,
    accounts: doc.tables.accounts.length,
    transactions: doc.tables.transactions.filter((t) => !t.deletedAt).length,
    trades: doc.tables.trades.filter((t) => !t.deletedAt).length,
    firstDate: dates[0] ?? null,
    lastDate: dates.at(-1) ?? null,
  }
}

/**
 * Substitui TODOS os dados do usuário pelos do backup (uma transação: ou tudo,
 * ou nada). Dados de mercado só se ACRESCENTAM (são públicos e compartilhados).
 */
export async function restoreBackup(db: Db, userId: string, doc: BackupDoc): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.run(sql`PRAGMA defer_foreign_keys = ON`)
    for (const table of [portfolioSnapshotParts, portfolioSnapshots, jobState]) await tx.delete(table).where(eq(table.userId, userId))
    const order = Object.keys(USER_TABLES) as UserTable[]
    for (const name of [...order].reverse()) {
      const table = USER_TABLES[name]
      await tx.delete(table).where(eq(table.userId, userId))
    }
    for (const [name, table] of Object.entries(MARKET_TABLES) as [keyof typeof MARKET_TABLES, (typeof MARKET_TABLES)[keyof typeof MARKET_TABLES]][]) {
      const rows = doc.market[name]
      for (let i = 0; i < rows.length; i += 200) await tx.insert(table).values(rows.slice(i, i + 200) as never).onConflictDoNothing()
    }
    for (const name of order) {
      const rows = doc.tables[name].map((r) => ({ ...r, userId }))
      for (let i = 0; i < rows.length; i += 200) await tx.insert(USER_TABLES[name]).values(rows.slice(i, i + 200) as never)
    }
  })
}

/** Nome do arquivo no Drive: a data no nome é o que a retenção usa. */
export function backupFileName(date: string): string {
  return `octopus-${date}.json.gz`
}
