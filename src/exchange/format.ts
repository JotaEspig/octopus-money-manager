import { z } from 'zod'
import type { AccountKind, RecurrenceFrequency, TransactionKind } from '@/domain/types'
import { ACCOUNT_KIND_LABEL, FREQUENCY_LABEL, KIND_LABEL } from '@/domain/labels'

/**
 * Formato de troca em JSON (`octopus-money-manager`, versão 1).
 *
 * É o contrato PÚBLICO: o app exporta neste formato e importa dele, e qualquer
 * pessoa pode gerar um arquivo assim a partir de outro app/banco. O JSON Schema
 * para download sai daqui (`exchangeJsonSchema`), então não há dois contratos.
 * Regras que JSON Schema não expressa (referências, nomes únicos…) ficam em
 * `validate.ts` e estão descritas em `docs/exchange.md`.
 *
 * Mudança incompatível = nova `version` + conversão da anterior. Campo novo e
 * OPCIONAL pode entrar na mesma versão.
 */

export const EXCHANGE_FORMAT = 'octopus-money-manager'
export const EXCHANGE_VERSION = 1
export const EXCHANGE_SCHEMA_ID = 'urn:octopus-money-manager:exchange:v1'
/** Nome do arquivo do JSON Schema para download. O export aponta `$schema` para ele:
 * salvo na mesma pasta, editores como o VS Code validam e completam o JSON. */
export const EXCHANGE_SCHEMA_FILE = 'octopus-money-manager.schema.json'

const keys = <K extends string>(labels: Record<K, string>) => Object.keys(labels) as [K, ...K[]]

/** Sem espaço e sem começar com = + - @ ' (viraria fórmula se o arquivo for aberto numa planilha). */
const id = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[^\s=+\-@'][^\s]*$/)
  .describe('Identificador estável e único dentro da coleção (ex.: um UUID). Reimportar o mesmo ID não duplica.')

const validDate = (s: string) => {
  const [y, m, d] = s.split('-').map(Number) as [number, number, number]
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(validDate, 'Data inexistente')
  .describe('Data local no formato AAAA-MM-DD, sem hora nem fuso.')

const ref = (desc: string) => id.nullable().default(null).describe(desc)
const cents = (desc: string) => z.number().int().describe(desc)
const text = (max: number, desc: string) => z.string().max(max).default('').describe(desc)

export const exchangeAccountSchema = z
  .strictObject({
    id,
    name: z.string().trim().min(1).max(100).describe('Nome da conta. Único (sem diferenciar maiúsculas/acentos): duas contas com o mesmo nome não se distinguem.'),
    kind: z.enum(keys<AccountKind>(ACCOUNT_KIND_LABEL)).describe('Tipo da conta.'),
    groupName: text(100, 'Grupo exibido (ex.: "Bancos", "Cartões").'),
    closingDay: z.number().int().min(1).max(31).nullable().default(null).describe('Só credit_card (obrigatório nele): dia em que a fatura fecha.'),
    dueDay: z.number().int().min(1).max(31).nullable().default(null).describe('Só credit_card (obrigatório nele): dia de vencimento da fatura.'),
    linkedAccountId: ref('Só debit_card: ID da conta (sem vínculo) onde as compras são debitadas. null nos outros.'),
    order: z.number().int().default(0).describe('Ordem de exibição.'),
    currency: z.string().regex(/^[A-Z]{3}$/).default('BRL').describe('Moeda ISO 4217.'),
    archived: z.boolean().default(false).describe('Arquivada: some das listas, mas continua valendo nos lançamentos antigos.'),
  })
  .describe('Conta, cartão ou carteira.')

export const exchangeCategorySchema = z
  .strictObject({
    id,
    name: z.string().trim().min(1).max(100).describe('Nome. Único entre as irmãs (mesmo tipo e mesma categoria pai).'),
    type: z.enum(['income', 'expense']).describe('Receita ou despesa.'),
    parentId: ref('ID da categoria pai, do mesmo tipo e sem pai (só há dois níveis). null para categoria de primeiro nível.'),
    order: z.number().int().default(0).describe('Ordem de exibição.'),
    archived: z.boolean().default(false).describe('Arquivada: some das listas, mas continua valendo nos lançamentos antigos.'),
  })
  .describe('Categoria ou subcategoria.')

export const exchangeTransactionSchema = z
  .strictObject({
    id,
    kind: z.enum(keys<TransactionKind>(KIND_LABEL)).describe('income/expense: valor positivo. transfer: de accountId para toAccountId. adjustment: correção de saldo, valor com sinal.'),
    date,
    accountId: id.describe('ID da conta (origem, na transferência).'),
    toAccountId: ref('ID da conta destino. Obrigatório em transfer; null nos outros tipos.'),
    categoryId: ref('ID de categoria do mesmo tipo do lançamento (income/expense). null em transfer e adjustment, ou se não tiver categoria.'),
    amountCents: cents('Valor em centavos inteiros da moeda da conta (R$ 12,34 = 1234). Positivo, exceto em adjustment; nunca zero.'),
    toAmountCents: z
      .number()
      .int()
      .positive()
      .optional()
      .describe('Só câmbio (transfer entre contas de moedas diferentes): quanto entrou no destino, em centavos da moeda dele. Obrigatório nesse caso; omita nos outros.'),
    description: text(500, 'Descrição livre.'),
    tags: z.array(z.string().trim().min(1).max(50)).default([]).describe('Etiquetas.'),
    installment: z
      .strictObject({
        groupId: id.describe('Mesmo valor em todas as parcelas da compra.'),
        number: z.number().int().min(1).describe('Número desta parcela (1 = primeira).'),
        total: z.number().int().min(1).describe('Total de parcelas.'),
      })
      .nullable()
      .default(null)
      .describe('Parcela de compra parcelada, ou null.'),
    recurrenceId: ref('ID da recorrência que gerou o lançamento, ou null.'),
    excludeFromReports: z.boolean().default(false).describe('Fora de gráficos e totais (não altera saldo).'),
    sourceUids: z.array(z.string().min(1)).default([]).describe('IDs de origem (ex.: backup .mmbak). Uso interno; pode omitir.'),
  })
  .describe('Lançamento.')

export const exchangeRecurrenceSchema = z
  .strictObject({
    id,
    kind: z.enum(['income', 'expense', 'transfer']).describe('Tipo do lançamento gerado.'),
    frequency: z.enum(keys<RecurrenceFrequency>(FREQUENCY_LABEL)).describe('Só monthly é gerada; unknown fica guardada sem gerar.'),
    accountId: id.describe('ID da conta.'),
    toAccountId: ref('ID da conta destino. Obrigatório em transfer; null nos outros tipos.'),
    categoryId: ref('ID de categoria do mesmo tipo (income/expense), ou null.'),
    amountCents: cents('Valor em centavos inteiros, positivo.'),
    description: text(500, 'Descrição dos lançamentos gerados.'),
    nextDate: date.describe('Próxima data a gerar (AAAA-MM-DD).'),
    endDate: date.nullable().default(null).describe('Última data a gerar (AAAA-MM-DD), ou null para sem fim.'),
    active: z.boolean().default(true).describe('Desativada não gera mais lançamentos.'),
  })
  .describe('Regra de lançamento recorrente (o app gera as ocorrências vencidas).')

export const exchangeSchema = z
  .strictObject({
    $schema: z.string().optional().describe('URL do JSON Schema (opcional, para editores).'),
    format: z.literal(EXCHANGE_FORMAT),
    version: z.literal(EXCHANGE_VERSION),
    exportedAt: z.iso.datetime({ offset: true }).optional().describe('Quando o arquivo foi gerado (ISO 8601).'),
    accounts: z.array(exchangeAccountSchema).default([]),
    categories: z.array(exchangeCategorySchema).default([]),
    transactions: z.array(exchangeTransactionSchema).default([]),
    recurrences: z.array(exchangeRecurrenceSchema).default([]),
  })
  .describe('Dados do Octopus Money Manager (contas, categorias, lançamentos e recorrências).')

/** Documento já validado (defaults aplicados). */
export type ExchangeDoc = z.output<typeof exchangeSchema>
/** O que alguém pode escrever (campos com default são opcionais). */
export type ExchangeInput = z.input<typeof exchangeSchema>

export function exchangeJsonSchema(): Record<string, unknown> {
  return {
    ...z.toJSONSchema(exchangeSchema, { io: 'input', target: 'draft-2020-12' }),
    $id: EXCHANGE_SCHEMA_ID,
    title: 'Octopus Money Manager — formato de troca v1',
  }
}
