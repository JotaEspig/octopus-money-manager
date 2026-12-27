import { and, eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { inTransaction } from '@/db/finance'
import { markHistoryDirty, writeJob } from '@/db/history'
import { deleteTrade as deleteTradeRow, readInvestments, saveAssets, saveContracts, saveTargets, saveTrades } from '@/db/investments'
import { accounts, instruments, trades } from '@/db/schema'
import { CLASS_EXCHANGES, EXCHANGE_CURRENCY, type Asset, type FixedIncomeContract, type Trade } from '@/investments/domain/types'
import type { AssetUpdate, ContractUpdate, TargetsInput } from '@/investments/lib/schemas'
import { InputError, NotFoundError } from '@/lib/errors'
import { ensureCaughtUp } from '@/server/catch-up'

/**
 * Escrita dos investimentos no banco. Depois de gravar, o histórico refaz a
 * partir da data da operação (retroativa ou não) e, se entrou ativo novo, as
 * cotações dele são buscadas — tudo antes de responder, para a tela já mostrar
 * a carteira certa.
 */

/** Id legível (o mesmo formato da época da planilha). */
export function newTradeId(input: Omit<Trade, 'id'>): string {
  const random = Math.random().toString(36).slice(2, 7)
  return `${input.date}-${input.kind}-${input.symbol}-${random}`.toLowerCase()
}

export async function createTrade(
  db: Db,
  userId: string,
  input: { trade: Omit<Trade, 'id'>; newAsset?: Asset | undefined; newContract?: Omit<FixedIncomeContract, 'marketValue'> | undefined },
): Promise<Trade> {
  const current = await readInvestments(db, userId)
  const known = new Set([...current.assets.map((a) => a.symbol), ...current.contracts.map((c) => c.symbol)])
  if (input.newAsset && known.has(input.newAsset.symbol)) throw new InputError(`O ativo ${input.newAsset.symbol} já está cadastrado.`)
  if (input.newContract && known.has(input.newContract.symbol)) throw new InputError(`O contrato ${input.newContract.symbol} já está cadastrado.`)
  const symbol = input.trade.symbol
  if (!known.has(symbol) && input.newAsset?.symbol !== symbol && input.newContract?.symbol !== symbol) {
    throw new InputError(`O ativo ${symbol} não está cadastrado.`)
  }

  await requireBrokerAccount(db, userId, input.trade.accountId, input.trade.currency)

  const trade: Trade = { ...input.trade, id: newTradeId(input.trade) }
  const at = new Date().toISOString()
  await inTransaction(db, async (tx) => {
    if (input.newAsset) await saveAssets(tx, userId, [input.newAsset], at)
    if (input.newContract) await saveContracts(tx, userId, [{ ...input.newContract, marketValue: 0 }], at)
    await saveTrades(tx, userId, [trade], at)
  })
  await markHistoryDirty(db, userId, trade.date)
  // Ativo novo, ou operação antes do que já temos de preço: o mercado tem de rodar de novo.
  await writeJob(db, userId, 'market', { doneUntil: null })
  await ensureCaughtUp(db, userId)
  return trade
}

/**
 * A conta da operação: existe, é do tipo investimento e não está arquivada.
 * É a fronteira entre as duas áreas — o resto do Finanças só vê o efeito.
 */
async function requireBrokerAccount(db: Db, userId: string, accountId: string | null, tradeCurrency: string): Promise<void> {
  if (!accountId) throw new InputError('Escolha a conta da corretora.')
  const [row] = await db.select().from(accounts).where(and(eq(accounts.userId, userId), eq(accounts.id, accountId)))
  if (!row) throw new InputError('A conta da corretora não existe mais. Recarregue a tela.')
  if (row.kind !== 'investment') throw new InputError(`"${row.name.trim()}" não é uma conta de investimento.`)
  if (row.archivedAt) throw new InputError(`"${row.name.trim()}" está arquivada.`)
  // Conta em reais aceita operação em dólar (converte pelo câmbio dela); conta
  // em dólar só aceita operação em dólar — real não vira dólar sem um câmbio.
  if (row.currency !== 'BRL' && row.currency !== tradeCurrency) {
    throw new InputError(`"${row.name.trim()}" é em ${row.currency}; esta operação é em ${tradeCurrency}.`)
  }
}

/** "Desfazer" de quem digitou errado (lógico). `false` se a operação não existe. */
export async function removeTrade(db: Db, userId: string, id: string): Promise<boolean> {
  const [row] = await db.select({ date: trades.date }).from(trades).where(and(eq(trades.userId, userId), eq(trades.id, id)))
  const removed = await deleteTradeRow(db, userId, id, new Date().toISOString())
  if (removed && row) {
    await markHistoryDirty(db, userId, row.date)
    await ensureCaughtUp(db, userId)
  }
  return removed
}

// ---------------------------------------------------------------------------
// Cadastro

/** Primeira operação do ativo: de onde o histórico precisa refazer. */
async function firstTradeDate(db: Db, userId: string, symbol: string): Promise<string | null> {
  const rows = await db.select({ date: trades.date }).from(trades).where(and(eq(trades.userId, userId), eq(trades.symbol, symbol))).orderBy(trades.date).limit(1)
  return rows[0]?.date ?? null
}

/**
 * Edita um ativo. Bolsa diferente = outra série de preços: desliga a série
 * antiga (a sincronização acha a nova) e refaz o histórico desde a 1ª operação.
 */
export async function updateAsset(db: Db, userId: string, symbol: string, patch: AssetUpdate): Promise<Asset> {
  const { assets } = await readInvestments(db, userId)
  const current = assets.find((a) => a.symbol === symbol)
  if (!current) throw new NotFoundError(`O ativo ${symbol} não existe.`)
  const updated: Asset = { ...current, name: patch.name, objective: patch.objective, exchange: patch.exchange, currency: EXCHANGE_CURRENCY[patch.exchange] }
  if (current.assetClass !== 'fixed_income') {
    const allowed: readonly string[] = CLASS_EXCHANGES[current.assetClass]
    if (!allowed.includes(patch.exchange)) throw new InputError(`A bolsa ${patch.exchange} não vale para ${current.assetClass}.`)
  }
  await saveAssets(db, userId, [updated], new Date().toISOString())
  const venueChanged = updated.exchange !== current.exchange || updated.currency !== current.currency
  const from = await firstTradeDate(db, userId, symbol)
  if (venueChanged) {
    await db.update(instruments).set({ seriesKey: null }).where(and(eq(instruments.userId, userId), eq(instruments.symbol, symbol)))
    await writeJob(db, userId, 'market', { doneUntil: null })
  }
  // Objetivo mudou o histórico por objetivo; bolsa mudou o preço.
  if (from) await markHistoryDirty(db, userId, from)
  await ensureCaughtUp(db, userId)
  return updated
}

export async function updateContract(db: Db, userId: string, symbol: string, patch: ContractUpdate): Promise<FixedIncomeContract> {
  const { contracts } = await readInvestments(db, userId)
  const current = contracts.find((c) => c.symbol === symbol)
  if (!current) throw new NotFoundError(`O contrato ${symbol} não existe.`)
  const updated: FixedIncomeContract = { ...current, ...patch }
  await saveContracts(db, userId, [updated], new Date().toISOString())
  const from = await firstTradeDate(db, userId, symbol)
  if (from) await markHistoryDirty(db, userId, from)
  await ensureCaughtUp(db, userId)
  return updated
}

export async function updateTargets(db: Db, userId: string, input: TargetsInput): Promise<void> {
  const clean = (r: Record<string, number | undefined>) => new Map(Object.entries(r).filter((e): e is [string, number] => typeof e[1] === 'number' && e[1] > 0))
  await inTransaction(db, async (tx) => {
    await saveTargets(tx, userId, 'class', clean(input.class))
    await saveTargets(tx, userId, 'objective', clean(input.objective))
  })
}
