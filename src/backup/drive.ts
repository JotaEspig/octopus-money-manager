import { Readable } from 'node:stream'
import { google } from 'googleapis'
import { authFromRefreshToken } from '@/sheets/auth'

/**
 * O pouco do Google Drive que o backup usa, atrás de uma interface (os testes
 * passam um Drive em memória). Escopo `drive.file`: o app só enxerga a pasta e
 * os arquivos que ele mesmo criou.
 */

export const FOLDER_NAME = 'Octopus — Backups'
const FOLDER_MIME = 'application/vnd.google-apps.folder'

export interface DriveFile {
  id: string
  name: string
  createdTime: string
  size: number
}

export interface DriveApi {
  /** A pasta de backups (reaproveita `knownId` se ainda existir; senão acha ou cria). */
  ensureFolder(knownId: string | null): Promise<string>
  upload(folderId: string, name: string, bytes: Buffer): Promise<string>
  list(folderId: string): Promise<DriveFile[]>
  download(fileId: string): Promise<Buffer>
  remove(fileId: string): Promise<void>
}

export function googleDrive(refreshToken: string): DriveApi {
  const drive = google.drive({ version: 'v3', auth: authFromRefreshToken(refreshToken) })
  return {
    async ensureFolder(knownId) {
      if (knownId) {
        const res = await drive.files.get({ fileId: knownId, fields: 'id, trashed' }).catch(() => null)
        if (res?.data.id && !res.data.trashed) return res.data.id
      }
      const found = await drive.files.list({ q: `mimeType = '${FOLDER_MIME}' and name = '${FOLDER_NAME}' and trashed = false`, fields: 'files(id)', spaces: 'drive' })
      const existing = found.data.files?.[0]?.id
      if (existing) return existing
      const created = await drive.files.create({ requestBody: { name: FOLDER_NAME, mimeType: FOLDER_MIME }, fields: 'id' })
      if (!created.data.id) throw new Error('O Google Drive não devolveu o ID da pasta criada.')
      return created.data.id
    },
    async upload(folderId, name, bytes) {
      const res = await drive.files.create({
        requestBody: { name, parents: [folderId], mimeType: 'application/gzip' },
        media: { mimeType: 'application/gzip', body: Readable.from(bytes) },
        fields: 'id',
      })
      if (!res.data.id) throw new Error('O Google Drive não devolveu o ID do backup enviado.')
      return res.data.id
    },
    async list(folderId) {
      const out: DriveFile[] = []
      let pageToken: string | undefined
      do {
        const res = await drive.files.list({
          q: `'${folderId}' in parents and trashed = false`,
          fields: 'nextPageToken, files(id, name, createdTime, size)',
          orderBy: 'createdTime desc',
          pageSize: 200,
          ...(pageToken ? { pageToken } : {}),
        })
        for (const f of res.data.files ?? []) {
          if (f.id && f.name) out.push({ id: f.id, name: f.name, createdTime: f.createdTime ?? '', size: Number(f.size ?? 0) })
        }
        pageToken = res.data.nextPageToken ?? undefined
      } while (pageToken)
      return out
    },
    async download(fileId) {
      const res = await drive.files.get({ fileId, alt: 'media' }, { responseType: 'arraybuffer' })
      return Buffer.from(res.data as ArrayBuffer)
    },
    async remove(fileId) {
      await drive.files.delete({ fileId })
    },
  }
}
