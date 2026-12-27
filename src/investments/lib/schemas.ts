import { z } from 'zod'
import {
  ASSET_CLASSES,
  CLASS_EXCHANGES,
  CURRENCIES,
  EXCHANGE_CURRENCY,
  EXCHANGE_LABELS,
  EXCHANGES,
  type Exchange,
  FIXED_INCOME_INDEXERS,
  OBJECTIVES,
  TRADE_KINDS,
} from '@/investments/domain/types'

/**
 * Validação compartilhada entre o formulário e a API.
 *
 * O mesmo schema roda nos dois lados de propósito: a interface não é uma
 * camada de conveniência sobre uma API permissiva — o que o formulário recusa,
 * a rota também recusa, e uma chamada direta por curl não consegue gravar
 * lixo no banco.
 */

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data deve estar no formato aaaa-mm-dd')

/**
 * Ticker ou id de contrato.
 *
 * Aqui uma lista de permitidos É a ferramenta certa, porque o campo tem forma
 * conhecida: `AAPL`, `PETR4`, `BRK.B`, `RF-CDB-BANCO-XP-2028`. Um ticker com
 * `=` não é um ticker digitado errado, é lixo. E este valor vira a chave das
 * operações e o ticker pedido às fontes de cotação.
 *
 * Para texto livre (nome, emissor, observação) a resposta é outra: neutralizar
 * na escrita, não bloquear. Ver `escapeSheetsFormula` em `sheets/repositories`.
 */
const symbol = z
  .string()
  .trim()
  .min(1, 'Informe o ativo')
  .max(40)
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9.\-_]*$/,
    'Use apenas letras, números, ponto, hífen e sublinhado',
  )
  .transform((value) => value.toUpperCase())

export const tradeInputSchema = z
  .object({
    date: isoDate,
    kind: z.enum(TRADE_KINDS),
    symbol,
    quantity: z.number().positive('Quantidade deve ser maior que zero'),
    unitPrice: z.number().nonnegative('Preço não pode ser negativo'),
    currency: z.enum(CURRENCIES),
    fees: z.number().nonnegative().default(0),
    fxRate: z.number().positive('Câmbio deve ser maior que zero'),
    note: z.string().trim().max(200).default(''),
    /**
     * Conta de investimento (Finanças) da corretora: o caixa de onde a compra
     * sai e para onde venda e provento entram. Obrigatória e sem padrão, pelo
     * mesmo motivo da classe: um palpite silencioso vira dinheiro saindo da
     * corretora errada. Que a conta existe e é de investimento, quem confere é
     * `createTrade` (o schema não vê o banco).
     */
    accountId: z.string({ message: 'Escolha a conta da corretora' }).trim().min(1, 'Escolha a conta da corretora'),
  })
  .refine((trade) => trade.currency !== 'BRL' || trade.fxRate === 1, {
    message: 'Operação em BRL deve ter câmbio 1',
    path: ['fxRate'],
  })

export type TradeInput = z.infer<typeof tradeInputSchema>

/**
 * Classe é obrigatória e sem padrão — nem aqui, nem no formulário. Classe
 * pré-selecionada vira ativo cadastrado na classe errada, e classe errada
 * desloca a alocação inteira sem ninguém notar.
 *
 * A corretora não é mais do ativo: cada operação diz a conta (`accountId`).
 *
 * A regra vale nos dois lados: o que o formulário exige, a rota também exige.
 */
export const assetInputSchema = z
  .object({
    symbol,
    name: z.string().trim().min(1, 'Informe o nome do ativo').max(120),
    assetClass: z.enum(ASSET_CLASSES, { message: 'Escolha a classe do ativo' }),
    currency: z.enum(CURRENCIES),
    /**
     * Segunda classificação, independente da classe. Obrigatória no cadastro —
     * mesmo quando o valor é sugerido automaticamente (CDI/FII/IPCA/prefixado),
     * o campo continua editável, e sugestão não confirmada não deveria passar
     * batido.
     */
    objective: z.enum(OBJECTIVES, { message: 'Escolha o objetivo do ativo' }),
    /**
     * Bolsa de negociação. Opcional na entrada: ausente, vale o padrão da
     * classe (`us` para Ações Exterior, `b3` para as brasileiras).
     */
    exchange: z.enum(EXCHANGES).optional(),
  })
  .transform((asset) => ({
    ...asset,
    exchange: (asset.exchange ?? defaultExchange(asset.assetClass)) as Exchange | '',
  }))
  .superRefine((asset, context) => {
    if (asset.assetClass === 'fixed_income' || asset.exchange === '') return
    const allowed = CLASS_EXCHANGES[asset.assetClass]
    if (!allowed.includes(asset.exchange)) {
      context.addIssue({
        code: 'custom',
        path: ['exchange'],
        message: `Bolsa ${EXCHANGE_LABELS[asset.exchange]} não vale para esta classe`,
      })
      return
    }
    // A moeda acompanha a bolsa: dólar em EUA/LSE, real na B3 (inclusive BDR).
    if (asset.currency !== EXCHANGE_CURRENCY[asset.exchange]) {
      context.addIssue({
        code: 'custom',
        path: ['currency'],
        message: `Ativo na bolsa ${EXCHANGE_LABELS[asset.exchange]} é cotado em ${EXCHANGE_CURRENCY[asset.exchange]}`,
      })
    }
  })

/** Bolsa padrão da classe; `''` para renda fixa, que não tem bolsa. */
export function defaultExchange(assetClass: (typeof ASSET_CLASSES)[number]): Exchange | '' {
  return assetClass === 'fixed_income' ? '' : CLASS_EXCHANGES[assetClass][0]!
}

export type AssetInput = z.infer<typeof assetInputSchema>

export const fixedIncomeInputSchema = z
  .object({
    symbol,
    name: z.string().trim().min(1, 'Informe o nome do papel').max(120),
    issuer: z.string().trim().min(1, 'Informe o emissor').max(80),
    indexer: z.enum(FIXED_INCOME_INDEXERS),
    /**
     * Fração, não porcentagem. `1.1` é 110% do CDI; `0.13` é 13% a.a. no
     * prefixado; `0.06` é IPCA + 6% a.a.
     */
    rate: z.number().positive('Taxa deve ser maior que zero'),
    issueDate: isoDate,
    maturity: isoDate,
    dailyLiquidity: z.boolean().default(false),
    fgc: z.boolean().default(false),
    objective: z.enum(OBJECTIVES, { message: 'Escolha o objetivo do ativo' }),
  })
  .refine((contract) => contract.maturity > contract.issueDate, {
    message: 'Vencimento deve ser depois da aplicação',
    path: ['maturity'],
  })

export type FixedIncomeInput = z.infer<typeof fixedIncomeInputSchema>

/**
 * Corpo do POST /api/trades. Um ativo novo pode vir junto da primeira
 * operação — é o caminho normal: você compra algo que ainda não está
 * cadastrado e não deveria precisar de dois passos para isso.
 */
export const createTradeSchema = z.object({
  trade: tradeInputSchema,
  newAsset: assetInputSchema.optional(),
  newContract: fixedIncomeInputSchema.optional(),
})

export type CreateTradeBody = z.infer<typeof createTradeSchema>

/** Traduz o erro do zod para `{ campo: mensagem }`, que é o que o formulário exibe. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const result: Record<string, string> = {}
  for (const issue of error.issues) {
    const path = issue.path.join('.')
    if (!result[path]) result[path] = issue.message
  }
  return result
}

// ---------------------------------------------------------------------------
// Cadastro (tela Investimentos → Cadastro). Ticker/ID e classe não mudam: são
// a chave das operações e a base do histórico por classe.

export const assetUpdateSchema = z
  .object({
    name: z.string().trim().min(1, 'Informe o nome do ativo').max(120),
    objective: z.enum(OBJECTIVES, { message: 'Escolha o objetivo do ativo' }),
    exchange: z.enum(EXCHANGES),
  })

export type AssetUpdate = z.infer<typeof assetUpdateSchema>

export const contractUpdateSchema = z
  .object({
    name: z.string().trim().min(1, 'Informe o nome do papel').max(120),
    issuer: z.string().trim().min(1, 'Informe o emissor').max(80),
    indexer: z.enum(FIXED_INCOME_INDEXERS),
    rate: z.number().positive('Taxa deve ser maior que zero'),
    issueDate: isoDate,
    maturity: isoDate,
    dailyLiquidity: z.boolean(),
    fgc: z.boolean(),
    objective: z.enum(OBJECTIVES, { message: 'Escolha o objetivo' }),
  })
  .refine((c) => c.maturity > c.issueDate, { message: 'Vencimento deve ser depois da aplicação', path: ['maturity'] })

export type ContractUpdate = z.infer<typeof contractUpdateSchema>

const fraction = z.number().min(0, 'A meta não pode ser negativa').max(1, 'A meta vai até 100%')

/** Metas em FRAÇÃO (0,4 = 40%). Soma acima de 100% é recusada. */
export const targetsSchema = z
  .object({
    class: z.partialRecord(z.enum(ASSET_CLASSES), fraction),
    objective: z.partialRecord(z.enum(OBJECTIVES), fraction),
  })
  .superRefine((t, ctx) => {
    for (const key of ['class', 'objective'] as const) {
      const sum = Object.values(t[key]).reduce<number>((s, v) => s + (v ?? 0), 0)
      if (sum > 1.0001) ctx.addIssue({ code: 'custom', path: [key], message: `As metas somam ${(sum * 100).toFixed(1)}% (máximo 100%)` })
    }
  })

export type TargetsInput = z.infer<typeof targetsSchema>
