import { sql } from 'drizzle-orm'
import { foreignKey, index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

/**
 * O banco do app (SQLite via libSQL) — fonte de verdade de finanças E
 * investimentos. Plano e decisões: `docs/plano-migracao-banco.md`.
 *
 * Convenções:
 * - Tudo que é do usuário tem `user_id` e chave `(user_id, id)`: os IDs vêm da
 *   planilha e do `.mmbak` (o `"11"` existe em contas de pessoas diferentes).
 * - Datas são texto ISO (`AAAA-MM-DD`) no fuso do usuário; instantes são ISO UTC.
 * - Finanças em centavos inteiros. Investimentos em `real` (quantidade, preço,
 *   câmbio), como o domínio já trabalha.
 * - Exclusão lógica (`deleted_at`) e `updated_at` para conflito otimista.
 * - Dados de mercado são públicos e compartilhados entre usuários.
 *
 * Mudou algo aqui? `npm run db:generate` cria a migração em `drizzle/`.
 */

const createdAt = () => text('created_at').notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`)
const updatedAt = () => text('updated_at').notNull()
const bool = (name: string) => integer(name, { mode: 'boolean' })

// ---------------------------------------------------------------------------
// Conta do usuário

export const users = sqliteTable('users', {
  /** `sub` do Google: a identidade que não muda (o e-mail pode mudar). */
  id: text('id').primaryKey(),
  email: text('email').notNull(),
  timeZone: text('time_zone').notNull().default('America/Sao_Paulo'),
  createdAt: createdAt(),
})

/** Uma linha por usuário que conectou o Google Drive (opcional). */
export const driveBackup = sqliteTable('drive_backup', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  connectedAt: text('connected_at').notNull(),
  /**
   * Refresh token do Drive (autorização incremental), CIFRADO com
   * `MONEY_SESSION_SECRET` — é o que deixa o backup semanal rodar sem ninguém
   * no app. Só serve para `drive.file`: os arquivos que o app criou.
   */
  refreshTokenEnc: text('refresh_token_enc'),
  folderId: text('folder_id'),
  lastBackupAt: text('last_backup_at'),
  lastFileId: text('last_file_id'),
  lastError: text('last_error'),
})

/**
 * Marcador da recuperação ao abrir (`docs/plano-migracao-banco.md`): até onde
 * a tarefa está em dia e, se algo retroativo aconteceu, de onde refazer.
 */
export const jobState = sqliteTable(
  'job_state',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** `recurrences` | `history`. */
    job: text('job').notNull(),
    doneUntil: text('done_until'),
    dirtyFrom: text('dirty_from'),
    lastRunAt: text('last_run_at'),
    lastError: text('last_error'),
  },
  (t) => [primaryKey({ columns: [t.userId, t.job] })],
)

/** Metas de alocação por classe e por objetivo (era a aba `Config` dos investimentos). */
export const allocationTargets = sqliteTable(
  'allocation_targets',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** `class` | `objective`. */
    dimension: text('dimension').notNull(),
    key: text('key').notNull(),
    /** Fração: 0,4 = 40%. */
    target: real('target').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.dimension, t.key] })],
)

export const userSettings = sqliteTable(
  'user_settings',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    value: text('value').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.key] })],
)

// ---------------------------------------------------------------------------
// Finanças

export const accounts = sqliteTable(
  'accounts',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    name: text('name').notNull(),
    kind: text('kind').notNull(),
    groupName: text('group_name').notNull().default(''),
    closingDay: integer('closing_day'),
    dueDay: integer('due_day'),
    /** Cartão de débito: conta onde as compras são debitadas. */
    linkedAccountId: text('linked_account_id'),
    currency: text('currency').notNull().default('BRL'),
    sortOrder: integer('sort_order').notNull().default(0),
    archivedAt: text('archived_at'),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.id] }),
    foreignKey({ columns: [t.userId, t.linkedAccountId], foreignColumns: [t.userId, t.id] }),
  ],
)

export const categories = sqliteTable(
  'categories',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    name: text('name').notNull(),
    /** `income` | `expense`. */
    type: text('type').notNull(),
    /** Dois níveis: a regra é do app (`catalog-plan.ts`), não do banco. */
    parentId: text('parent_id'),
    sortOrder: integer('sort_order').notNull().default(0),
    archivedAt: text('archived_at'),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.id] }),
    foreignKey({ columns: [t.userId, t.parentId], foreignColumns: [t.userId, t.id] }),
  ],
)

export const recurrences = sqliteTable(
  'recurrences',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    kind: text('kind').notNull(),
    frequency: text('frequency').notNull(),
    accountId: text('account_id').notNull(),
    toAccountId: text('to_account_id'),
    categoryId: text('category_id'),
    amountCents: integer('amount_cents').notNull(),
    description: text('description').notNull().default(''),
    nextDate: text('next_date').notNull(),
    endDate: text('end_date'),
    active: bool('active').notNull().default(true),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.id] }),
    foreignKey({ columns: [t.userId, t.accountId], foreignColumns: [accounts.userId, accounts.id] }),
    foreignKey({ columns: [t.userId, t.toAccountId], foreignColumns: [accounts.userId, accounts.id] }),
    foreignKey({ columns: [t.userId, t.categoryId], foreignColumns: [categories.userId, categories.id] }),
  ],
)

export const transactions = sqliteTable(
  'transactions',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    /** `income` | `expense` | `transfer` | `adjustment` (este com sinal). */
    kind: text('kind').notNull(),
    date: text('date').notNull(),
    accountId: text('account_id').notNull(),
    toAccountId: text('to_account_id'),
    categoryId: text('category_id'),
    amountCents: integer('amount_cents').notNull(),
    /**
     * Câmbio: transferência entre contas de moedas diferentes. `amount_cents` é
     * o que sai (moeda da origem), este é o que entra (moeda do destino).
     * `NULL` em todo o resto — transferência na mesma moeda entra igual.
     */
    toAmountCents: integer('to_amount_cents'),
    description: text('description').notNull().default(''),
    excludedFromReports: bool('excluded_from_reports').notNull().default(false),
    installmentGroupId: text('installment_group_id'),
    installmentNumber: integer('installment_number'),
    installmentTotal: integer('installment_total'),
    recurrenceId: text('recurrence_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: text('deleted_at'),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.id] }),
    foreignKey({ columns: [t.userId, t.accountId], foreignColumns: [accounts.userId, accounts.id] }),
    foreignKey({ columns: [t.userId, t.toAccountId], foreignColumns: [accounts.userId, accounts.id] }),
    foreignKey({ columns: [t.userId, t.categoryId], foreignColumns: [categories.userId, categories.id] }),
    // Sem FK para a recorrência: o Apps Script antigo gerou lançamentos de regras
    // que depois foram apagadas à mão na planilha — a referência fica, solta.
    index('transactions_by_date').on(t.userId, t.date),
    index('transactions_by_account').on(t.userId, t.accountId, t.date),
  ],
)

export const transactionTags = sqliteTable(
  'transaction_tags',
  {
    userId: text('user_id').notNull(),
    transactionId: text('transaction_id').notNull(),
    tag: text('tag').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.transactionId, t.tag] }),
    foreignKey({ columns: [t.userId, t.transactionId], foreignColumns: [transactions.userId, transactions.id] }).onDelete('cascade'),
  ],
)

/** uids originais do `.mmbak`: tornam a reimportação idempotente. */
export const transactionSources = sqliteTable(
  'transaction_sources',
  {
    userId: text('user_id').notNull(),
    transactionId: text('transaction_id').notNull(),
    sourceUid: text('source_uid').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.transactionId, t.sourceUid] }),
    uniqueIndex('transaction_sources_uid').on(t.userId, t.sourceUid),
    foreignKey({ columns: [t.userId, t.transactionId], foreignColumns: [transactions.userId, transactions.id] }).onDelete('cascade'),
  ],
)

// ---------------------------------------------------------------------------
// Dados de mercado (públicos, compartilhados entre usuários)

/**
 * Uma série de preços: ativo numa bolsa, com o ticker de cada fonte. O VUAA
 * cadastrado como EUA mas negociado em Londres foi o motivo de existir.
 */
export const marketSeries = sqliteTable('market_series', {
  /** `SIMBOLO@bolsa`, ex.: `WEGE3@b3`, `VUAA@lse`. */
  key: text('key').primaryKey(),
  /** Ticker na fonte principal (Yahoo), ex.: `WEGE3.SA`, `VUAA.L`. */
  providerSymbol: text('provider_symbol').notNull(),
  currency: text('currency').notNull(),
  /** 1, ou 0,01 quando a fonte cota em centavos (GBp, ZAc). */
  unitScale: real('unit_scale').notNull().default(1),
  fetchedUntil: text('fetched_until'),
  lastError: text('last_error'),
})

/**
 * Fechamento SEM ajuste de desdobramento (bate com a quantidade do livro na
 * data), já na moeda da série (centavos de libra viram libra). Passado nunca é
 * rebuscado — exceto quando surge um desdobramento novo (`market_splits`).
 */
export const marketPrices = sqliteTable(
  'market_prices',
  {
    seriesKey: text('series_key')
      .notNull()
      .references(() => marketSeries.key, { onDelete: 'cascade' }),
    date: text('date').notNull(),
    close: real('close').notNull(),
    source: text('source').notNull(),
    fetchedAt: text('fetched_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.seriesKey, t.date] })],
)

/**
 * Desdobramentos e grupamentos de cada série, como a fonte informa. O Yahoo
 * devolve fechamentos JÁ AJUSTADOS por desdobramento; com estes eventos o app
 * desfaz o ajuste e guarda o preço real do dia, que bate com a quantidade do
 * livro de operações naquela data.
 */
export const marketSplits = sqliteTable(
  'market_splits',
  {
    seriesKey: text('series_key')
      .notNull()
      .references(() => marketSeries.key, { onDelete: 'cascade' }),
    /** Primeiro pregão já negociado na proporção nova. */
    date: text('date').notNull(),
    /** 10:1 → numerator 10, denominator 1 (cada ação vira dez). */
    numerator: real('numerator').notNull(),
    denominator: real('denominator').notNull(),
  },
  (t) => [primaryKey({ columns: [t.seriesKey, t.date] })],
)

export const fxRates = sqliteTable(
  'fx_rates',
  {
    /** Moeda estrangeira; a cotação é quantos reais vale uma unidade dela. */
    currency: text('currency').notNull(),
    date: text('date').notNull(),
    rateBrl: real('rate_brl').notNull(),
    source: text('source').notNull(),
  },
  (t) => [primaryKey({ columns: [t.currency, t.date] })],
)

export const cdiRates = sqliteTable('cdi_rates', {
  date: text('date').primaryKey(),
  /** Fração ao dia (0,00050788 = 0,050788%). */
  rateDaily: real('rate_daily').notNull(),
})

export const ipcaRates = sqliteTable('ipca_rates', {
  /** `AAAA-MM`. */
  month: text('month').primaryKey(),
  /** Fração ao mês (0,0036 = 0,36%). */
  rateMonthly: real('rate_monthly').notNull(),
  /** Projeção enquanto o IBGE não divulga; refeita ao publicar. */
  provisional: bool('provisional').notNull().default(false),
})

// ---------------------------------------------------------------------------
// Investimentos

/** Ativos listados e contratos de renda fixa (as abas `Ativos` e `Contratos RF`). */
export const instruments = sqliteTable(
  'instruments',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Ticker (`WEGE3`) ou id do contrato (`RF-TESOURO-SELIC-2031`). Chave de `trades.symbol`. */
    symbol: text('symbol').notNull(),
    /** `listed` | `fixed_income`. */
    kind: text('kind').notNull(),
    name: text('name').notNull(),
    assetClass: text('asset_class').notNull(),
    currency: text('currency').notNull(),
    /** `us` | `lse` | `b3`; vazio em renda fixa. */
    exchange: text('exchange').notNull().default(''),
    /**
     * LEGADO: corretora em texto, de antes de cada operação apontar para uma
     * conta de investimento (`trades.account_id`). Só o `scripts/link-brokers.ts`
     * lê; o app não grava mais. Sai numa migração futura.
     */
    broker: text('broker').notNull().default(''),
    objective: text('objective').notNull().default(''),
    /** Série de preços (só ativos listados). */
    seriesKey: text('series_key').references(() => marketSeries.key),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.symbol] })],
)

/** Termos do contrato de renda fixa: 1:1 com `instruments` de `kind = fixed_income`. */
export const fixedIncomeTerms = sqliteTable(
  'fixed_income_terms',
  {
    userId: text('user_id').notNull(),
    symbol: text('symbol').notNull(),
    issuer: text('issuer').notNull().default(''),
    /** `cdi` | `prefixed` | `ipca`. */
    indexer: text('indexer').notNull(),
    rate: real('rate').notNull(),
    issueDate: text('issue_date').notNull(),
    maturity: text('maturity'),
    dailyLiquidity: bool('daily_liquidity').notNull().default(false),
    fgc: bool('fgc').notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.symbol] }),
    foreignKey({ columns: [t.userId, t.symbol], foreignColumns: [instruments.userId, instruments.symbol] }).onDelete('cascade'),
  ],
)

export const trades = sqliteTable(
  'trades',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    date: text('date').notNull(),
    /** `buy` | `sell` | `dividend` | `interest` (depois `split`). */
    kind: text('kind').notNull(),
    symbol: text('symbol').notNull(),
    quantity: real('quantity').notNull(),
    unitPrice: real('unit_price').notNull(),
    currency: text('currency').notNull(),
    fees: real('fees').notNull().default(0),
    fxRate: real('fx_rate').notNull().default(1),
    note: text('note').notNull().default(''),
    /**
     * Conta de investimento (Finanças) onde o dinheiro da operação entra ou sai:
     * o caixa da corretora. `NULL` só em operação antiga ainda não ligada.
     */
    accountId: text('account_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: text('deleted_at'),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.id] }),
    foreignKey({ columns: [t.userId, t.symbol], foreignColumns: [instruments.userId, instruments.symbol] }),
    foreignKey({ columns: [t.userId, t.accountId], foreignColumns: [accounts.userId, accounts.id] }),
    index('trades_by_date').on(t.userId, t.date),
  ],
)

/** CACHE: patrimônio por dia, recalculável a partir de operações + mercado. */
export const portfolioSnapshots = sqliteTable(
  'portfolio_snapshots',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    date: text('date').notNull(),
    totalBrl: real('total_brl').notNull(),
    /** Algum preço faltou e o último conhecido foi usado. */
    estimated: bool('estimated').notNull().default(false),
    /** Usou IPCA projetado (ainda não divulgado). */
    provisional: bool('provisional').notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.userId, t.date] })],
)

export const portfolioSnapshotParts = sqliteTable(
  'portfolio_snapshot_parts',
  {
    userId: text('user_id').notNull(),
    date: text('date').notNull(),
    /** `class` | `objective`. */
    dimension: text('dimension').notNull(),
    key: text('key').notNull(),
    valueBrl: real('value_brl').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.date, t.dimension, t.key] }),
    foreignKey({ columns: [t.userId, t.date], foreignColumns: [portfolioSnapshots.userId, portfolioSnapshots.date] }).onDelete('cascade'),
  ],
)

/** A aba Histórico da planilha, importada como estava — só leitura, para auditoria. */
export const legacyHistory = sqliteTable(
  'legacy_history',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    date: text('date').notNull(),
    totalBrl: real('total_brl').notNull(),
    /** `{ "<coluna>": valor }` — classes e `goal_<objetivo>`, como na aba. */
    parts: text('parts', { mode: 'json' }).$type<Record<string, number>>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.date] })],
)
