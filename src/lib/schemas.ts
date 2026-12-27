import { z } from 'zod'
import { parseDate } from './dates'

/**
 * Schemas de entrada — os MESMOS que o formulário e as rotas usam: o que a
 * interface recusa, a rota também recusa; uma chamada por curl não grava o que o
 * formulário não deixaria.
 *
 * `amount` chega em REAIS (é o que a pessoa digita); a conversão para centavos
 * acontece uma vez, no servidor.
 */

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida')
  .refine((s) => {
    try {
      const { year, month, day } = parseDate(s)
      const d = new Date(Date.UTC(year, month - 1, day))
      return d.getUTCMonth() === month - 1 && d.getUTCDate() === day // rejeita 31/02
    } catch {
      return false
    }
  }, 'Data inexistente')

const money = z
  .number('Informe o valor')
  .refine((n) => Number.isFinite(n), 'Valor inválido')
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, 'Use no máximo 2 casas decimais')

const base = {
  kind: z.enum(['income', 'expense', 'transfer', 'adjustment']),
  date: isoDate,
  accountId: z.string().min(1, 'Escolha a conta'),
  toAccountId: z.string().min(1).nullish(),
  categoryId: z.string().min(1).nullish(),
  amount: money,
  /**
   * Só câmbio (transferência entre contas de moedas diferentes): quanto ENTRA
   * no destino, na moeda dele. Se é câmbio ou não, quem decide é o plano, que
   * conhece as moedas das contas (`plan.ts`).
   */
  toAmount: money.nullish(),
  description: z.string().max(200, 'No máximo 200 caracteres').default(''),
  tags: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
  excludeFromReports: z.boolean().default(false),
}

type Draft = {
  kind: 'income' | 'expense' | 'transfer' | 'adjustment'
  accountId: string
  toAccountId?: string | null | undefined
  amount: number
  toAmount?: number | null | undefined
  installments?: number
  repeatMonthly?: boolean
}

/** Regras que dependem de mais de um campo. */
function crossChecks(v: Draft, ctx: z.RefinementCtx) {
  const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message })
  if (v.kind === 'transfer') {
    if (!v.toAccountId) issue('toAccountId', 'Escolha a conta de destino')
    else if (v.toAccountId === v.accountId) issue('toAccountId', 'Origem e destino são a mesma conta')
  }
  if (v.toAmount != null && v.kind !== 'transfer') issue('toAmount', 'Valor recebido só existe em transferência (câmbio)')
  if (v.toAmount != null && v.toAmount <= 0) issue('toAmount', 'O valor recebido deve ser positivo')
  if (v.kind === 'adjustment') {
    if (v.amount === 0) issue('amount', 'O ajuste não pode ser zero')
  } else if (v.amount <= 0) {
    issue('amount', 'O valor deve ser positivo')
  }
  const installments = v.installments ?? 1
  if (installments > 1 && v.kind !== 'expense') issue('installments', 'Só despesa pode ser parcelada')
  if (installments > 1 && v.repeatMonthly) issue('repeatMonthly', 'Parcelada e recorrente não combinam')
  if (v.repeatMonthly && (v.kind === 'transfer' || v.kind === 'adjustment')) {
    if (v.kind === 'adjustment') issue('repeatMonthly', 'Ajuste não se repete')
  }
}

/** Novo lançamento. Parcelas e recorrência só existem na criação. */
export const createTransactionSchema = z
  .object({
    ...base,
    installments: z.number().int().min(1).max(60, 'No máximo 60 parcelas').default(1),
    repeatMonthly: z.boolean().default(false),
  })
  .superRefine(crossChecks)

/** Edição de UM lançamento. `expectedUpdatedAt` é o carimbo que o app leu: se mudou, é conflito. */
export const updateTransactionSchema = z
  .object({ ...base, expectedUpdatedAt: z.string().default('') })
  .superRefine(crossChecks)

/** Pagar fatura = transferência da conta para o cartão. */
export const payCardSchema = z.object({
  cardId: z.string().min(1),
  fromAccountId: z.string().min(1, 'Escolha de qual conta sai o pagamento'),
  date: isoDate,
  amount: money.refine((n) => n > 0, 'O valor deve ser positivo'),
})

export type CreateTransactionInput = z.infer<typeof createTransactionSchema>
export type UpdateTransactionInput = z.infer<typeof updateTransactionSchema>
export type PayCardInput = z.infer<typeof payCardSchema>

/** `{ campo: mensagem }` para o formulário mostrar embaixo de cada campo. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_'
    if (!(key in out)) out[key] = issue.message
  }
  return out
}

/** Edição de uma recorrência mensal. Só o que faz sentido mudar depois de criada. */
export const updateRecurrenceSchema = z
  .object({
    description: z.string().max(200, 'No máximo 200 caracteres').default(''),
    amount: money.refine((n) => n > 0, 'O valor deve ser positivo'),
    nextDate: isoDate,
    endDate: isoDate.nullish(),
    active: z.boolean(),
    expectedUpdatedAt: z.string().default(''),
  })
  .superRefine((v, ctx) => {
    if (v.active && v.endDate && v.endDate < v.nextDate) {
      ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'Termina antes da próxima data. Desmarque “Ativa” para encerrar.' })
    }
  })

export type UpdateRecurrenceInput = z.infer<typeof updateRecurrenceSchema>

// ---------------------------------------------------------------------------
// Contas e categorias
// ---------------------------------------------------------------------------

const ACCOUNT_KINDS = ['cash', 'account', 'credit_card', 'debit_card', 'savings', 'loan', 'prepaid', 'investment', 'overdraft', 'insurance', 'other'] as const

/** Moedas que uma conta pode ter. As do mercado (`src/market/`): PTAX existe para elas. */
export const ACCOUNT_CURRENCIES = ['BRL', 'USD'] as const

const day = z.number('Informe o dia').int('Use um número inteiro').min(1, 'Entre 1 e 31').max(31, 'Entre 1 e 31')

/** Conta, cartão ou reserva. `initialBalance` só vale na criação (vira um ajuste de saldo). */
export const accountInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Informe o nome').max(80, 'No máximo 80 caracteres'),
    kind: z.enum(ACCOUNT_KINDS),
    closingDay: day.nullish(),
    dueDay: day.nullish(),
    linkedAccountId: z.string().min(1).nullish(),
    archived: z.boolean().default(false),
    initialBalance: money.nullish(),
    /** Ausente na edição = mantém. Na criação, padrão BRL. */
    currency: z.enum(ACCOUNT_CURRENCIES).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.currency && v.currency !== 'BRL' && (v.kind === 'credit_card' || v.kind === 'debit_card')) {
      ctx.addIssue({ code: 'custom', path: ['currency'], message: 'Cartão só em reais' })
    }
    if (v.kind === 'credit_card') {
      if (v.closingDay == null) ctx.addIssue({ code: 'custom', path: ['closingDay'], message: 'Informe o dia de fechamento' })
      if (v.dueDay == null) ctx.addIssue({ code: 'custom', path: ['dueDay'], message: 'Informe o dia de vencimento' })
    }
  })

/** Categoria ou subcategoria (no máximo dois níveis). */
export const categoryInputSchema = z.object({
  name: z.string().trim().min(1, 'Informe o nome').max(60, 'No máximo 60 caracteres'),
  type: z.enum(['income', 'expense']),
  parentId: z.string().min(1).nullish(),
  archived: z.boolean().default(false),
})

export type AccountInput = z.infer<typeof accountInputSchema>
export type CategoryInput = z.infer<typeof categoryInputSchema>
