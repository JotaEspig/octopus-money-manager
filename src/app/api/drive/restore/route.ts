import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { restoreFromDrive } from '@/backup/service'
import { errorResponse } from '@/lib/api'
import { currentUser } from '@/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const bodySchema = z.object({ fileId: z.string().min(1), confirm: z.literal(true) })

/** Substitui os dados pelos do backup (guarda antes uma cópia do banco em data/restauracoes/). */
export async function POST(request: NextRequest) {
  try {
    const { fileId } = bodySchema.parse(await request.json())
    const { db, userId } = await currentUser({ catchUp: false })
    const summary = await restoreFromDrive(db, userId, fileId)
    return NextResponse.json(summary)
  } catch (error) {
    return errorResponse(error)
  }
}
