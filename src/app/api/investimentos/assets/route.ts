import { and, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { readInvestments } from '@/db/investments'
import { accounts } from '@/db/schema'
import { errorResponse } from '@/investments/lib/api'
import { currentUser } from '@/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Alimenta o formulário: ativos e contratos de RF juntos, e as contas de
 * investimento do Finanças (o caixa de cada corretora). Arquivadas vêm marcadas
 * — servem para dar nome às operações antigas, não para escolher.
 */
export async function GET() {
  try {
    const { db, userId } = await currentUser()
    const [data, brokerRows] = await Promise.all([
      readInvestments(db, userId),
      db
        .select({ id: accounts.id, name: accounts.name, archivedAt: accounts.archivedAt })
        .from(accounts)
        .where(and(eq(accounts.userId, userId), eq(accounts.kind, 'investment')))
        .orderBy(accounts.sortOrder, accounts.name),
    ])
    return NextResponse.json({
      brokerAccounts: brokerRows.map((a) => ({ id: a.id, name: a.name.trim(), archived: a.archivedAt !== null })),
      assets: data.assets,
      contracts: data.contracts.map(({ symbol, name, issuer, indexer, maturity }) => ({ symbol, name, issuer, indexer, maturity })),
    })
  } catch (error) {
    return errorResponse(error)
  }
}
