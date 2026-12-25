import { NextResponse } from 'next/server'
import { errorResponse as baseErrorResponse } from '@/lib/api'
import { FxError } from './fx'

/**
 * Tradução de erro para resposta HTTP nas rotas de investimentos.
 *
 * Reaproveita a do app (login, planilha não escolhida, validação, setup) e só
 * acrescenta o que é deste módulo: a PTAX do Banco Central fora do ar é 502,
 * não culpa da requisição.
 */
export function errorResponse(error: unknown): NextResponse {
  if (error instanceof FxError) {
    return NextResponse.json({ error: error.message }, { status: 502 })
  }
  return baseErrorResponse(error)
}
