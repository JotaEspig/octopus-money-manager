import { NextResponse } from 'next/server'
import { disconnectDrive, driveStatus } from '@/backup/service'
import { errorResponse } from '@/lib/api'
import { currentUser } from '@/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Estado do backup no Google Drive. */
export async function GET() {
  try {
    const { db, userId } = await currentUser({ catchUp: false })
    return NextResponse.json(await driveStatus(db, userId))
  } catch (error) {
    return errorResponse(error)
  }
}

/** Desconecta: para os backups (os arquivos continuam no Drive). */
export async function DELETE() {
  try {
    const { db, userId } = await currentUser({ catchUp: false })
    await disconnectDrive(db, userId)
    return new NextResponse(null, { status: 204 })
  } catch (error) {
    return errorResponse(error)
  }
}
