import { NextResponse } from 'next/server'
import { errorResponse } from '@/lib/api'
import { requireSession } from '@/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Quem entrou. */
export async function GET() {
  try {
    const session = await requireSession()
    return NextResponse.json({ email: session.email })
  } catch (error) {
    return errorResponse(error)
  }
}
