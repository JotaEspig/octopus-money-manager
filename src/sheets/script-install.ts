import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { google } from 'googleapis'
import { SetupError } from '@/lib/env'
import { readConfig, writeConfig } from './bootstrap'
import type { SheetsContext } from './client'

/**
 * Instala (ou atualiza) o Apps Script VINCULADO à planilha pela Apps Script API,
 * para ninguém precisar colar código em Extensões → Apps Script.
 *
 * - O ID do projeto fica em `Config` (`script_id`): não há API que liste os
 *   scripts vinculados a uma planilha, então sem isso criaríamos um a cada vez.
 * - `script_hash` guarda o hash do `Code.gs` enviado: se o arquivo mudou no app,
 *   reenvia — o script da planilha deixa de ficar para trás em silêncio.
 * - O gatilho DIÁRIO não pode ser criado por API: a pessoa autoriza uma vez pelo
 *   menu da planilha ("Money Manager → Instalar gatilho diário", ou "Carteira →
 *   Ativar atualização diária" nos investimentos). O `onEdit` é gatilho simples
 *   e funciona assim que o código chega.
 *
 * Serve às DUAS planilhas: cada módulo descreve o seu script num `ScriptTarget`
 * (título, arquivo e como ler/gravar a aba `Config`, que difere entre elas).
 */

export interface ScriptTarget {
  /** Nome do projeto no Apps Script. */
  title: string
  /** Caminho do `Code.gs`, relativo à raiz do repositório. */
  path: readonly string[]
  readConfig(ctx: SheetsContext, key: string): Promise<string | null>
  writeConfig(ctx: SheetsContext, key: string, value: string, description: string): Promise<void>
}

/** O script da planilha de finanças (`apps-script/Code.gs`). */
export const FINANCE_SCRIPT: ScriptTarget = {
  title: 'Money Manager',
  path: ['apps-script', 'Code.gs'],
  readConfig,
  writeConfig,
}

export const SCRIPT_ID_KEY = 'script_id'
export const SCRIPT_HASH_KEY = 'script_hash'

export const APPS_SCRIPT_SETTINGS_URL = 'https://script.google.com/home/usersettings'

const MANIFEST = {
  timeZone: 'America/Sao_Paulo',
  exceptionLogging: 'STACKDRIVER',
  runtimeVersion: 'V8',
}

export function scriptSource(target: ScriptTarget = FINANCE_SCRIPT, root = process.cwd()): string {
  return readFileSync(/*turbopackIgnore: true*/ join(root, ...target.path), 'utf8')
}

export function scriptHash(source: string): string {
  return createHash('sha256').update(source).update(JSON.stringify(MANIFEST)).digest('hex').slice(0, 16)
}

export type ScriptStatus = 'created' | 'updated' | 'current'

export interface ScriptReport {
  status: ScriptStatus
  scriptId: string
  editorUrl: string
}

function apiError(error: unknown): Error {
  const e = error as { code?: number; message?: string }
  if (e.code === 403 && /Apps Script API/i.test(e.message ?? '')) {
    return new SetupError(
      `Sua conta Google ainda não permite que apps instalem scripts. Ative a "Google Apps Script API" em ${APPS_SCRIPT_SETTINGS_URL} e tente de novo (pode levar alguns minutos para valer).`,
    )
  }
  return error instanceof Error ? error : new Error(String(error))
}

export async function ensureScript(
  ctx: SheetsContext,
  options: { force?: boolean } = {},
  target: ScriptTarget = FINANCE_SCRIPT,
): Promise<ScriptReport> {
  const { readConfig, writeConfig } = target
  const script = google.script({ version: 'v1', auth: ctx.auth })
  const source = scriptSource(target)
  const hash = scriptHash(source)
  const files = [
    { name: 'appsscript', type: 'JSON', source: JSON.stringify(MANIFEST, null, 2) },
    { name: 'Code', type: 'SERVER_JS', source },
  ]

  let scriptId = await readConfig(ctx, SCRIPT_ID_KEY)
  let status: ScriptStatus = 'current'

  if (scriptId) {
    // O projeto pode ter sido apagado à mão; aí criamos outro.
    try {
      await script.projects.get({ scriptId })
    } catch (error) {
      if ((error as { code?: number }).code !== 404) throw apiError(error)
      scriptId = null
    }
  }

  try {
    if (!scriptId) {
      const res = await script.projects.create({ requestBody: { title: target.title, parentId: ctx.spreadsheetId } })
      scriptId = res.data.scriptId ?? null
      if (!scriptId) throw new Error('A Apps Script API não devolveu o ID do projeto criado.')
      await writeConfig(ctx, SCRIPT_ID_KEY, scriptId, 'Apps Script vinculado (instalado pelo app)')
      status = 'created'
    }
    const stored = await readConfig(ctx, SCRIPT_HASH_KEY)
    if (status === 'created' || options.force || stored !== hash) {
      await script.projects.updateContent({ scriptId, requestBody: { files } })
      await writeConfig(ctx, SCRIPT_HASH_KEY, hash, 'Versão do Code.gs enviada pelo app')
      if (status === 'current') status = 'updated'
    }
  } catch (error) {
    throw apiError(error)
  }

  return { status, scriptId, editorUrl: `https://script.google.com/d/${scriptId}/edit` }
}
