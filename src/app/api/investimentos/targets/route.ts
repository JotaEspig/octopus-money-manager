import { NextResponse, type NextRequest } from 'next/server'
import { readInvestments } from '@/db/investments'
import { updateTargets } from '@/investments/data/commands'
import { errorResponse } from '@/investments/lib/api'
import { targetsSchema } from '@/investments/lib/schemas'
import { currentUser } from '@/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Metas de alocação por classe e por objetivo, em fração. */
export async function GET() {
  try {
    const { db, userId } = await currentUser()
    const data = await readInvestments(db, userId)
    return NextResponse.json({ class: Object.fromEntries(data.targets), objective: Object.fromEntries(data.objectiveTargets) })
  } catch (error) {
    return errorResponse(error)
  }
}

export async function PUT(request: NextRequest) {
  try {
    const input = targetsSchema.parse(await request.json())
    const { db, userId } = await currentUser()
    await updateTargets(db, userId, input)
    return new NextResponse(null, { status: 204 })
  } catch (error) {
    return errorResponse(error)
  }
}
