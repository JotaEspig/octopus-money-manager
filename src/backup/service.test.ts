import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openTestDb, type OpenDb } from '@/db/client'
import { ensureUser, readFinance, saveAccounts } from '@/db/finance'
import type { DriveApi, DriveFile } from './drive'
import { backupOnAccess, connectDrive, disconnectDrive, driveStatus, listDriveBackups, previewDriveBackup, restoreFromDrive, runBackup, weeklyBackups } from './service'

process.env.MONEY_SESSION_SECRET ??= 'x'.repeat(40)
process.env.GOOGLE_CLIENT_ID ??= 'id'
process.env.GOOGLE_CLIENT_SECRET ??= 'segredo'

/** Drive em memória; anota o token com que foi aberto. */
function fakeDrive() {
  const files = new Map<string, DriveFile & { folder: string; bytes: Buffer }>()
  const tokens: string[] = []
  let folders = 0
  let n = 0
  const api: DriveApi = {
    ensureFolder: async (known) => known ?? `pasta-${++folders}`,
    upload: async (folder, name, bytes) => {
      const id = `f${++n}`
      files.set(id, { id, name, createdTime: new Date().toISOString(), size: bytes.length, folder, bytes })
      return id
    },
    list: async (folder) => [...files.values()].filter((f) => f.folder === folder),
    download: async (id) => files.get(id)!.bytes,
    remove: async (id) => void files.delete(id),
  }
  return { files, tokens, factory: (token: string) => (tokens.push(token), api) }
}

let conn: OpenDb
beforeEach(async () => {
  conn = await openTestDb()
  await ensureUser(conn.db, { id: 'u1', email: 'a@b.c' })
  await saveAccounts(conn.db, 'u1', [{ id: 'bank', name: 'Banco', kind: 'account', groupName: '', closingDay: null, dueDay: null, linkedAccountId: null, order: 0, currency: 'BRL' }], new Set(), '2026-12-01T00:00:00.000Z')
})
afterEach(() => conn.client.close())

describe('backup no Google Drive', () => {
  it('conectar guarda o token CIFRADO e faz o primeiro backup', async () => {
    const drive = fakeDrive()
    await connectDrive(conn.db, 'u1', 'refresh-secreto', drive.factory)
    const raw = await conn.client.execute("select refresh_token_enc from drive_backup where user_id = 'u1'")
    expect(String(raw.rows[0]!.refresh_token_enc)).not.toContain('refresh-secreto')
    expect(drive.tokens).toEqual(['refresh-secreto'])
    expect(drive.files.size).toBe(1)
    expect((await driveStatus(conn.db, 'u1')).connected).toBe(true)
  })

  it('ao entrar: no máximo um backup por dia', async () => {
    const drive = fakeDrive()
    await connectDrive(conn.db, 'u1', 'rt', drive.factory)
    expect(await backupOnAccess(conn.db, 'u1', drive.factory)).toBe(false)
    await conn.client.execute(`update drive_backup set last_backup_at = '2026-01-01T00:00:00.000Z'`)
    expect(await backupOnAccess(conn.db, 'u1', drive.factory)).toBe(true)
  })

  it('semanal: só quem está há 7 dias sem backup', async () => {
    const drive = fakeDrive()
    await connectDrive(conn.db, 'u1', 'rt', drive.factory)
    expect(await weeklyBackups(conn.db, drive.factory)).toBe(0)
    await conn.client.execute(`update drive_backup set last_backup_at = '2026-01-01T00:00:00.000Z'`)
    expect(await weeklyBackups(conn.db, drive.factory)).toBe(1)
  })

  it('restaurar traz os dados do arquivo escolhido', async () => {
    const drive = fakeDrive()
    await connectDrive(conn.db, 'u1', 'rt', drive.factory)
    const [file] = await listDriveBackups(conn.db, 'u1', drive.factory)
    expect(await previewDriveBackup(conn.db, 'u1', file!.id, drive.factory)).toMatchObject({ accounts: 1 })
    await saveAccounts(conn.db, 'u1', [{ id: 'novo', name: 'Nova', kind: 'cash', groupName: '', closingDay: null, dueDay: null, linkedAccountId: null, order: 1, currency: 'BRL' }], new Set(), '2026-12-02T00:00:00.000Z')
    await restoreFromDrive(conn.db, 'u1', file!.id, drive.factory, { safetyCopy: false })
    expect((await readFinance(conn.db, 'u1')).accounts.map((a) => a.id)).toEqual(['bank'])
  })

  it('falha fica registrada; desconectar para os backups', async () => {
    const drive = fakeDrive()
    await connectDrive(conn.db, 'u1', 'rt', drive.factory)
    const broken = (() => ({ ensureFolder: async () => { throw new Error('sem rede') } })) as unknown as typeof drive.factory
    await expect(runBackup(conn.db, 'u1', broken)).rejects.toThrow('sem rede')
    expect((await driveStatus(conn.db, 'u1')).lastError).toBe('sem rede')
    await disconnectDrive(conn.db, 'u1')
    expect((await driveStatus(conn.db, 'u1')).connected).toBe(false)
    expect(await backupOnAccess(conn.db, 'u1', drive.factory)).toBe(false)
  })
})
