/**
 * Cliente do Google Sheets da planilha de INVESTIMENTOS.
 *
 * É o mesmo contexto da planilha de finanças (`@/sheets/client`): a credencial
 * é a do usuário que entrou com Google, e cada módulo só muda o ID da planilha.
 * Quem monta o contexto é `src/server/request.ts` (app) ou `cli-auth.ts`
 * (scripts e MCP) — nada aqui lê arquivo de chave.
 */

export { createContext, type SheetsContext } from '@/sheets/client'

/**
 * Traduz os erros da API do Google para algo acionável. O segundo argumento
 * existe só por compatibilidade com quem chama passando o contexto.
 */
export function explainSheetsError(error: unknown, _context?: unknown): string {
  const status = (error as { status?: number; code?: number })?.status ?? (error as { code?: number })?.code
  const message = error instanceof Error ? error.message : String(error)

  if (status === 401) {
    return 'O acesso à sua conta Google expirou ou foi revogado. Saia e entre de novo.'
  }
  if (status === 403) {
    return (
      'O app não tem acesso a esta planilha. Com o login do Google ele só enxerga as planilhas ' +
      'que criou ou que você escolheu no seletor: escolha-a de novo em "Configurar planilhas".'
    )
  }
  if (status === 404) {
    return 'Planilha não encontrada. Ela pode ter sido apagada: escolha outra em "Configurar planilhas".'
  }
  if (status === 429) {
    return 'Limite de requisições do Google atingido (300/min). Espere um minuto e tente de novo.'
  }
  return message
}
