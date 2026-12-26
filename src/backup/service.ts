import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { eq, sql } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { driveBackup, users } from '@/db/schema'
import { loadEnv } from '@/lib/env'
import { localDate } from '@/market/http'
import { openText, sealText } from '@/server/session'
import { backupFileName, buildBackup, decodeBackup, encodeBackup, restoreBackup, summarize, type BackupSummary } from './backup'
import { googleDrive, type DriveApi } from './drive'
import { filesToDelete } from './retention'

/**
 * Backup no Google Drive (opcional): conectar, fazer, reter e restaurar.
 *
 * Quando roda (decisão do usuário, ver o plano): ao entrar no app / subir o
 * servidor — no máximo um por dia — e semanalmente com o servidor rodando
 * (`instrumentation.ts`), além do botão "Fazer backup agora".
 */

export type DriveFactory = (refreshToken: string) => DriveApi

const secret = () => loadEnv().sessionSecret

export interface DriveStatus {
  connected: boolean
  connectedAt: string | null
  lastBackupAt: string | null
  lastError: string | null
}

export async function driveStatus(db: Db, userId: string): Promise<DriveStatus> {
  const [row] = await db.select().from(driveBackup).where(eq(driveBackup.userId, userId))
  return { connected: Boolean(row?.refreshTokenEnc), connectedAt: row?.connectedAt ?? null, lastBackupAt: row?.lastBackupAt ?? null, lastError: row?.lastError ?? null }
}

async function driveFor(db: Db, userId: string, factory: DriveFactory) {
  const [row] = await db.select().from(driveBackup).where(eq(driveBackup.userId, userId))
  const token = openText(row?.refreshTokenEnc, secret())
  if (!row || !token) throw new Error('O Google Drive não está conectado.')
  return { row, drive: factory(token) }
}

/** Guarda a credencial do Drive (cifrada), prepara a pasta e faz o primeiro backup. */
export async function connectDrive(db: Db, userId: string, refreshToken: string, factory: DriveFactory = googleDrive): Promise<void> {
  const now = new Date().toISOString()
  const enc = sealText(refreshToken, secret())
  await db
    .insert(driveBackup)
    .values({ userId, connectedAt: now, refreshTokenEnc: enc, lastError: null })
    .onConflictDoUpdate({ target: driveBackup.userId, set: { connectedAt: now, refreshTokenEnc: enc, lastError: null } })
  await runBackup(db, userId, factory)
}

/** Para os backups. Os arquivos continuam no Drive; a autorização do Google não é revogada (é a mesma do login). */
export async function disconnectDrive(db: Db, userId: string): Promise<void> {
  await db.delete(driveBackup).where(eq(driveBackup.userId, userId))
}

async function today(db: Db, userId: string): Promise<string> {
  const [u] = await db.select({ tz: users.timeZone }).from(users).where(eq(users.id, userId))
  return localDate(Math.floor(Date.now() / 1000), u?.tz ?? 'America/Sao_Paulo')
}

/** Faz um backup agora: monta, envia e aplica a retenção. Falha fica registrada para a tela. */
export async function runBackup(db: Db, userId: string, factory: DriveFactory = googleDrive): Promise<{ fileId: string; deleted: number }> {
  const { row, drive } = await driveFor(db, userId, factory)
  try {
    const folderId = await drive.ensureFolder(row.folderId)
    const date = await today(db, userId)
    const fileId = await drive.upload(folderId, backupFileName(date), encodeBackup(await buildBackup(db, userId)))
    const files = (await drive.list(folderId))
      .map((f) => ({ id: f.id, date: /octopus-(\d{4}-\d{2}-\d{2})/.exec(f.name)?.[1] ?? f.createdTime.slice(0, 10) }))
      .filter((f) => f.date)
    const gone = filesToDelete(files)
    for (const id of gone) await drive.remove(id)
    await db.update(driveBackup).set({ folderId, lastBackupAt: new Date().toISOString(), lastFileId: fileId, lastError: null }).where(eq(driveBackup.userId, userId))
    return { fileId, deleted: gone.length }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await db.update(driveBackup).set({ lastError: message }).where(eq(driveBackup.userId, userId))
    throw error
  }
}

/** Ao entrar no app: um backup por dia, se o Drive estiver conectado. Nunca lança. */
export async function backupOnAccess(db: Db, userId: string, factory: DriveFactory = googleDrive): Promise<boolean> {
  const status = await driveStatus(db, userId)
  if (!status.connected) return false
  if (status.lastBackupAt && localDate(Math.floor(Date.parse(status.lastBackupAt) / 1000), 'America/Sao_Paulo') >= (await today(db, userId))) return false
  try {
    await runBackup(db, userId, factory)
    return true
  } catch {
    return false
  }
}

/** Temporizador do servidor: quem tem Drive conectado e está há 7 dias sem backup. */
export async function weeklyBackups(db: Db, factory: DriveFactory = googleDrive): Promise<number> {
  const due = await db
    .select({ userId: driveBackup.userId })
    .from(driveBackup)
    .where(sql`${driveBackup.refreshTokenEnc} IS NOT NULL AND (${driveBackup.lastBackupAt} IS NULL OR ${driveBackup.lastBackupAt} < ${new Date(Date.now() - 7 * 86_400_000).toISOString()})`)
  let done = 0
  for (const { userId } of due) {
    try {
      await runBackup(db, userId, factory)
      done += 1
    } catch {
      // Fica em `last_error`; a tela mostra.
    }
  }
  return done
}

export interface DriveBackupEntry {
  id: string
  name: string
  createdTime: string
  size: number
}

export async function listDriveBackups(db: Db, userId: string, factory: DriveFactory = googleDrive): Promise<DriveBackupEntry[]> {
  const { row, drive } = await driveFor(db, userId, factory)
  if (!row.folderId) return []
  return (await drive.list(row.folderId)).filter((f) => f.name.startsWith('octopus-'))
}

/** Lê um backup do Drive e mostra o que tem (antes de confirmar a restauração). */
export async function previewDriveBackup(db: Db, userId: string, fileId: string, factory: DriveFactory = googleDrive): Promise<BackupSummary> {
  const { drive } = await driveFor(db, userId, factory)
  return summarize(decodeBackup(await drive.download(fileId)))
}

/**
 * Restaura um backup do Drive. Antes, guarda uma cópia do banco inteiro em
 * `data/restauracoes/` — restaurar é substituir, e precisa ter volta.
 */
export async function restoreFromDrive(db: Db, userId: string, fileId: string, factory: DriveFactory = googleDrive, options: { safetyCopy?: boolean } = {}): Promise<BackupSummary> {
  const { drive } = await driveFor(db, userId, factory)
  const doc = decodeBackup(await drive.download(fileId))
  if (options.safetyCopy !== false) {
    const dir = resolve(/* turbopackIgnore: true */ process.cwd(), 'data', 'restauracoes')
    mkdirSync(dir, { recursive: true })
    const file = resolve(dir, `antes-de-restaurar-${new Date().toISOString().replaceAll(':', '-')}.db`)
    await db.run(sql.raw(`VACUUM INTO '${file.replaceAll("'", "''")}'`))
  }
  await restoreBackup(db, userId, doc)
  return summarize(doc)
}
