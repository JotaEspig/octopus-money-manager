import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { InputError } from '@/lib/errors'
import { readMmbak } from '@/import/mmbak'
import { fromExchange } from '@/exchange/convert'
import { ExchangeValidationError, parseExchange, validateExchange } from '@/exchange/validate'
import { importBackup, type ImportReport } from '@/sheets/import'
import { getContext, getData } from './store'

/**
 * Importação do arquivo enviado pela interface: backup `.mmbak` ou JSON do
 * formato de troca (`src/exchange/`). O tipo é decidido pelo conteúdo.
 *
 * O arquivo chega como bytes; o leitor (`node:sqlite`) precisa de um CAMINHO,
 * então vai para um diretório temporário que é apagado SEMPRE no fim — o backup
 * é dado financeiro pessoal e não pode ficar em disco.
 */

const SQLITE_MAGIC = 'SQLite format 3\u0000'
const MAX_BYTES = 50 * 1024 * 1024

export interface ImportOutcome {
  report: ImportReport
  /** Avisos do backup (conta inexistente, tipo desconhecido…) — nada é descartado em silêncio. */
  warnings: string[]
  dryRun: boolean
  /** Problemas de validação do JSON (só quando o arquivo é recusado). */
  problems?: string[]
}

/** Recusa cedo o que claramente não é um backup do Money Manager. */
export function assertLooksLikeBackup(bytes: Uint8Array): void {
  if (bytes.byteLength === 0) throw new InputError('O arquivo está vazio.')
  if (bytes.byteLength > MAX_BYTES) throw new InputError('O arquivo é grande demais para ser um backup do Money Manager.')
  const head = Buffer.from(bytes.subarray(0, SQLITE_MAGIC.length)).toString('latin1')
  if (head !== SQLITE_MAGIC) throw new InputError('Este arquivo não parece um backup .mmbak do Money Manager (não é um banco SQLite).')
}

/** JSON começa com `{` (depois de BOM/espaços); `.mmbak` é SQLite. */
export function looksLikeJson(bytes: Uint8Array): boolean {
  const head = Buffer.from(bytes.subarray(0, 64)).toString('utf8').replace(/^\uFEFF/, '').trimStart()
  return head.startsWith('{')
}

export async function importJsonBytes(bytes: Uint8Array, dryRun: boolean): Promise<ImportOutcome> {
  if (bytes.byteLength > MAX_BYTES) throw new InputError('O arquivo é grande demais.')
  let json: unknown
  try {
    json = JSON.parse(Buffer.from(bytes).toString('utf8').replace(/^\uFEFF/, ''))
  } catch (e) {
    throw new InputError(`O arquivo não é um JSON válido: ${e instanceof Error ? e.message : String(e)}`)
  }
  const doc = parseExchange(json)
  const current = await getData({ fresh: true })
  const problems = validateExchange(doc, current)
  if (problems.length > 0) throw new ExchangeValidationError(problems)
  const report = await importBackup(getContext(), fromExchange(doc), { dryRun })
  if (!dryRun) await getData({ fresh: true })
  return { report, warnings: [], dryRun }
}

export async function importBackupBytes(bytes: Uint8Array, dryRun: boolean): Promise<ImportOutcome> {
  if (looksLikeJson(bytes)) return importJsonBytes(bytes, dryRun)
  assertLooksLikeBackup(bytes)
  const dir = await mkdtemp(join(tmpdir(), 'mmbak-upload-'))
  try {
    const path = join(dir, 'upload.mmbak')
    await writeFile(path, bytes, { mode: 0o600 })

    let backup
    try {
      backup = readMmbak(path)
    } catch (e) {
      // Um SQLite qualquer (sem as tabelas do Money Manager) cai aqui.
      throw new InputError(`Não consegui ler este backup: ${e instanceof Error ? e.message : String(e)}`)
    }

    const report = await importBackup(getContext(), backup, { dryRun })
    if (!dryRun) await getData({ fresh: true }) // o cache passa a refletir o que foi importado
    return { report, warnings: backup.warnings.slice(0, 30), dryRun }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
