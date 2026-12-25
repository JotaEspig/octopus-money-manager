import type { Account, Category, Recurrence, Transaction } from '@/domain/types'

/**
 * Snapshot que a API entrega ao navegador. Tipos puros (JSON), sem `Map`/`Set`,
 * para atravessar a rede sem surpresa. É importado dos dois lados.
 */
export interface AppData {
  accounts: Account[]
  categories: Category[]
  transactions: Transaction[]
  recurrences: Recurrence[]
  /** Ids de contas arquivadas (continuam valendo para lançamentos antigos). */
  archivedAccountIds: string[]
  /** Categorias arquivadas (somem das listas de escolha). */
  archivedCategoryIds: string[]
  /** Recorrências desativadas. */
  inactiveRecurrenceIds: string[]
  /** `Atualizado em` por id de lançamento — vai de volta na edição para detectar conflito. */
  stamps: Record<string, string>
  /** Linhas da planilha que não deu para ler (mostradas, nunca engolidas). */
  issues: { sheet: string; row: number; messages: string[] }[]
  /** Quando o servidor leu a planilha (ISO UTC). */
  loadedAt: string
  /** Hoje no fuso do usuário, `AAAA-MM-DD`. */
  today: string
  spreadsheetUrl: string
}
