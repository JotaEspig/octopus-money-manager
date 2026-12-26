import { NextResponse } from 'next/server'
import { runBackup } from '@/backup/service'
import { errorResponse } from '@/lib/api'
import { currentUser } from '@/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** "Fazer backup agora". */
export async function POST() {
  try {
    const { db, userId } = await currentUser({ catchUp: false })
    return NextResponse.json(await runBackup(db, userId))
  } catch (error) {
    return errorResponse(error)
  }
}
