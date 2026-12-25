import { NextResponse, type NextRequest } from 'next/server'
import { errorResponse } from '@/lib/api'
import { withSheets } from '@/server/request'
import { importBackupBytes } from '@/server/import-backup'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Importa um backup `.mmbak` (corpo = os bytes do arquivo). `?dryRun=1` só
 * simula e devolve o que seria acrescentado. A importação só ACRESCENTA: o que
 * já existe na planilha (mesmo ID) não é tocado.
 */
export async function POST(request: NextRequest) {
  try {
    return await withSheets(async () => {
      const bytes = new Uint8Array(await request.arrayBuffer())
      const dryRun = request.nextUrl.searchParams.get('dryRun') === '1'
      return NextResponse.json(await importBackupBytes(bytes, dryRun))
    })
  } catch (error) {
    return errorResponse(error)
  }
}
