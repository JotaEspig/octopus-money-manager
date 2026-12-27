import type { FinanceData as SheetData } from '@/db/finance'
import type { ImportSource } from '@/server/import-db'
import { EXCHANGE_FORMAT, EXCHANGE_SCHEMA_FILE, EXCHANGE_VERSION, type ExchangeDoc } from './format'

/**
 * Finanças → JSON (exportar) e JSON → domínio (importar). Sem regra de negócio:
 * só mapeia campos. A validação de referências fica em `validate.ts`.
 */

export function toExchange(data: SheetData, exportedAt = new Date()): ExchangeDoc {
  return {
    $schema: `./${EXCHANGE_SCHEMA_FILE}`,
    format: EXCHANGE_FORMAT,
    version: EXCHANGE_VERSION,
    exportedAt: exportedAt.toISOString(),
    accounts: data.accounts.map((a) => ({ ...a, archived: data.archivedAccountIds.has(a.id) })),
    categories: data.categories.map((c) => ({ ...c, archived: data.archivedCategoryIds.has(c.id) })),
    // Lançamentos calculados das operações do Investimentos não são do ledger:
    // exportá-los faria a reimportação gravá-los como lançamentos de verdade.
    // `brlCents` é conversão de leitura (`src/domain/fx.ts`), não dado.
    transactions: data.transactions.filter((t) => !t.tradeId).map(({ brlCents: _brl, tradeId: _trade, ...t }) => ({ ...t })),
    recurrences: data.recurrences.map((r) => ({ ...r, active: !data.inactiveRecurrenceIds.has(r.id) })),
  }
}

export function fromExchange(doc: ExchangeDoc): ImportSource {
  return {
    accounts: doc.accounts.map(({ archived: _a, ...a }) => a),
    categories: doc.categories.map(({ archived: _a, ...c }) => c),
    transactions: doc.transactions.map((t) => ({ ...t })),
    recurrences: doc.recurrences.map(({ active: _a, ...r }) => r),
    archivedAccountIds: new Set(doc.accounts.filter((a) => a.archived).map((a) => a.id)),
    archivedCategoryIds: new Set(doc.categories.filter((c) => c.archived).map((c) => c.id)),
    inactiveRecurrenceIds: new Set(doc.recurrences.filter((r) => !r.active).map((r) => r.id)),
  }
}
