import { NextResponse } from 'next/server'
import { ZodError } from 'zod'
import { AuthRequiredError, ConflictError, InputError, NoSpreadsheetError, NotFoundError } from './errors'
import { SetupError } from './env'
import { fieldErrors } from './schemas'
import { SchemaDriftError } from '@/sheets/bootstrap'
import { ImportConflictError } from '@/server/import-db'
import { ExchangeValidationError } from '@/exchange/validate'

/**
 * Tradução de erro para resposta HTTP. Cada tipo de falha vira o status que
 * descreve o que aconteceu, e a mensagem é a que já foi escrita para ser
 * acionável — nada de "Internal Server Error" quando a causa é uma planilha
 * não compartilhada.
 */
export function errorResponse(error: unknown): NextResponse {
  // `needs` diz à interface qual tela mostrar no lugar do conteúdo.
  if (error instanceof AuthRequiredError) return NextResponse.json({ error: error.message, needs: 'login' }, { status: 401 })
  if (error instanceof NoSpreadsheetError) return NextResponse.json({ error: error.message, needs: 'spreadsheet', module: error.module }, { status: 409 })
  if (error instanceof ExchangeValidationError) {
    return NextResponse.json({ error: error.message, problems: error.problems }, { status: 422 })
  }
  if (error instanceof ZodError) {
    return NextResponse.json({ error: 'Dados inválidos', fields: fieldErrors(error) }, { status: 422 })
  }
  if (error instanceof InputError || error instanceof ImportConflictError) return NextResponse.json({ error: error.message }, { status: 422 })
  if (error instanceof NotFoundError) return NextResponse.json({ error: error.message }, { status: 404 })
  if (error instanceof ConflictError) return NextResponse.json({ error: error.message, conflict: true }, { status: 409 })
  if (error instanceof SetupError || error instanceof SchemaDriftError) {
    // Configuração incompleta: não é culpa da requisição.
    return NextResponse.json({ error: error.message, setup: true }, { status: 503 })
  }
  console.error(error)
  return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 })
}
