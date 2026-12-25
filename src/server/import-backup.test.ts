import { readdirSync } from 'node:fs'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { InputError } from '@/lib/errors'
import { assertLooksLikeBackup, importBackupBytes } from './import-backup'

const leftovers = () => readdirSync(tmpdir()).filter((n) => n.startsWith('mmbak-upload-'))

/** Um SQLite válido, mas que NÃO é do Money Manager (sem as tabelas dele). */
function foreignSqlite(): Uint8Array {
  const dir = mkdtempSync(join(tmpdir(), 'foreign-'))
  try {
    const path = join(dir, 'x.db')
    const db = new DatabaseSync(path)
    db.exec('CREATE TABLE notes (id INTEGER, body TEXT); INSERT INTO notes VALUES (1, \'oi\')')
    db.close()
    return new Uint8Array(readFileSync(path))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('assertLooksLikeBackup', () => {
  it('recusa arquivo vazio, texto e o que não é SQLite', () => {
    expect(() => assertLooksLikeBackup(new Uint8Array())).toThrow(/vazio/)
    expect(() => assertLooksLikeBackup(new TextEncoder().encode('Data,Valor\n1,2'))).toThrow(/não é um banco SQLite/)
  })
  it('aceita o cabeçalho de um SQLite', () => {
    expect(() => assertLooksLikeBackup(foreignSqlite())).not.toThrow()
  })
})

describe('importBackupBytes', () => {
  it('um SQLite que não é do Money Manager vira erro de entrada (422), sem tocar na planilha', async () => {
    await expect(importBackupBytes(foreignSqlite(), true)).rejects.toThrow(InputError)
    await expect(importBackupBytes(foreignSqlite(), true)).rejects.toThrow(/Não consegui ler este backup/)
  })

  it('não deixa o backup em disco, nem quando dá erro', async () => {
    const before = leftovers().length
    await importBackupBytes(foreignSqlite(), true).catch(() => undefined)
    await importBackupBytes(new TextEncoder().encode('lixo'), true).catch(() => undefined)
    expect(leftovers().length).toBe(before)
  })
})
