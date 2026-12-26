import { isNotNull } from 'drizzle-orm'
import { getDb } from '@/db/instance'
import { driveBackup } from '@/db/schema'
import { backupOnAccess, weeklyBackups } from './service'

/** De quanto em quanto tempo o servidor confere quem está há 7 dias sem backup. */
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000
/** Espera o servidor assentar antes do backup de "subiu o servidor". */
const STARTUP_DELAY_MS = 60 * 1000

const g = globalThis as typeof globalThis & { __octopusBackupTimers?: boolean }

export function startBackupTimers(): void {
  if (g.__octopusBackupTimers) return
  g.__octopusBackupTimers = true

  setTimeout(() => {
    void (async () => {
      const db = await getDb()
      const connected = await db.select({ userId: driveBackup.userId }).from(driveBackup).where(isNotNull(driveBackup.refreshTokenEnc))
      for (const { userId } of connected) await backupOnAccess(db, userId)
    })().catch(() => undefined)
  }, STARTUP_DELAY_MS).unref()

  setInterval(() => {
    void getDb()
      .then((db) => weeklyBackups(db))
      .catch(() => undefined)
  }, CHECK_EVERY_MS).unref()
}

