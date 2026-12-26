/**
 * Erros de negócio que viram status HTTP próprio em `api.ts`. Cada um carrega
 * uma mensagem já escrita para a pessoa, não para o log.
 */

/** O que foi pedido não existe (ou foi apagado na planilha). */
export class NotFoundError extends Error {
  override name = 'NotFoundError'
}

/** A linha mudou na planilha depois que o app a leu. */
export class ConflictError extends Error {
  override name = 'ConflictError'
}

/** Entrada coerente em formato, mas inválida para o que existe (conta apagada, categoria de outro tipo…). */
export class InputError extends Error {
  override name = 'InputError'
}

/** Ninguém entrou com Google, ou o acesso foi revogado/expirou. A interface mostra o login. */
export class AuthRequiredError extends Error {
  override name = 'AuthRequiredError'
}

/** Entrou, mas ainda não escolheu (ou criou) a planilha do módulo. A interface mostra a escolha. */
export class NoSpreadsheetError extends Error {
  override name = 'NoSpreadsheetError'
  constructor(
    message: string,
    /** Módulo cuja planilha falta (`finance` ou `investments`). */
    readonly module: 'finance' | 'investments' = 'finance',
  ) {
    super(message)
  }
}
