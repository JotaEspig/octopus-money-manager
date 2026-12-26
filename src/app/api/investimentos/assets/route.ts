import { NextResponse } from 'next/server'
import { errorResponse } from '@/investments/lib/api'
import { investmentsSheets } from '@/server/request'
import { readPortfolioData, spreadsheetUrl } from '@/investments/sheets/repositories'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Alimenta o seletor de ativo do formulário — ações/ETFs e contratos de RF juntos. */
export async function GET() {
  try {
    const context = await investmentsSheets()
    const data = await readPortfolioData(context)

    return NextResponse.json({
      assets: data.assets,
      contracts: data.contracts.map(({ symbol, name, issuer, indexer, maturity }) => ({
        symbol,
        name,
        issuer,
        indexer,
        maturity,
      })),
      spreadsheetUrl: spreadsheetUrl(context),
    })
  } catch (error) {
    return errorResponse(error)
  }
}
