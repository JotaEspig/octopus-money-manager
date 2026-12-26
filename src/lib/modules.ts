/**
 * Os dois módulos do app. Cada um tem a SUA planilha no Google Drive da
 * pessoa; a Visão geral só lê das duas.
 */
export const MODULES = ['finance', 'investments'] as const
export type Module = (typeof MODULES)[number]

/** Planilha escolhida para cada módulo; ausente até a pessoa criar ou escolher. */
export type Spreadsheets = Partial<Record<Module, string>>

export const MODULE_LABELS: Record<Module, string> = {
  finance: 'Finanças',
  investments: 'Investimentos',
}

/** Onde cada módulo vive na interface. */
export const MODULE_PATHS: Record<Module, string> = {
  finance: '/financas',
  investments: '/investimentos',
}

export function isModule(value: unknown): value is Module {
  return typeof value === 'string' && (MODULES as readonly string[]).includes(value)
}

/**
 * Lê as planilhas de um objeto salvo (cookie ou token da CLI). Aceita o formato
 * antigo, de quando o app só tinha finanças: `spreadsheetId` solto vira `finance`.
 */
export function readSpreadsheets(raw: { spreadsheets?: unknown; spreadsheetId?: unknown }): Spreadsheets {
  const out: Spreadsheets = {}
  if (typeof raw.spreadsheetId === 'string' && raw.spreadsheetId) out.finance = raw.spreadsheetId
  if (raw.spreadsheets && typeof raw.spreadsheets === 'object') {
    for (const [key, value] of Object.entries(raw.spreadsheets as Record<string, unknown>)) {
      if (isModule(key) && typeof value === 'string' && value) out[key] = value
    }
  }
  return out
}
