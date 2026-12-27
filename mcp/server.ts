#!/usr/bin/env node
/**
 * Servidor MCP do Money Manager — LEITURA E ESCRITA.
 *
 * Dá a um agente acesso às finanças (banco do app) por ferramentas tipadas: consultar saldos,
 * faturas e relatórios, verificar problemas e fazer lançamentos/edições.
 *
 * Decisões (detalhes em docs/mcp.md):
 *
 * 1. NÃO passa pela API HTTP: chama `src/server/commands.ts` e `src/domain/`
 *    direto, então funciona com o `next dev` desligado e responde os mesmos
 *    números que o app.
 * 2. Escreve pelas MESMAS regras do app (`plan.ts` + schemas de entrada): o
 *    agente não grava nada que o formulário recusaria.
 * 3. Edição e exclusão exigem `expectedUpdatedAt` (lido em `money_transactions`):
 *    se o registro mudou depois (no app), a gravação é recusada (conflito).
 * 4. Exclusão é LÓGICA (o registro fica marcado como excluído) — dá para desfazer.
 *
 * Dados: o banco local `data/octopus.db` (usuário único, ou `OCTOPUS_USER_EMAIL`).
 * Antes de responder, põe o dia em dia (recorrências, cotações), como o app.
 */

import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z, ZodError } from 'zod'

// O Claude Code lança o servidor de qualquer diretório; .env.local e secrets/ são relativos ao projeto.
process.chdir(resolve(dirname(fileURLToPath(import.meta.url)), '..'))

const { localDate } = await import('../src/lib/dates')
const { SetupError } = await import('../src/lib/env')
const { AuthRequiredError, ConflictError, InputError, NotFoundError } = await import('../src/lib/errors')
const { fieldErrors, accountInputSchema, categoryInputSchema, createTransactionSchema, payCardSchema, updateRecurrenceSchema, updateTransactionSchema } =
  await import('../src/lib/schemas')
const { getDb } = await import('../src/db/instance')
const { localUserId } = await import('../src/server/local-user')
const { ensureCaughtUp } = await import('../src/server/catch-up')
const commands = await import('../src/server/commands')
const { getData, runInScope } = await import('../src/server/store')
const q = await import('../src/server/queries')

const server = new McpServer({ name: 'money-manager', version: '0.1.0' })

let userId: string | null = null
/** Roda no escopo do usuário do banco local, com o dia em dia (recorrências e cotações). */
async function scoped<T>(fn: () => Promise<T>): Promise<T> {
  const db = await getDb()
  userId ??= await localUserId(db)
  await ensureCaughtUp(db, userId)
  return runInScope({ db, userId }, fn)
}

const today = () => localDate(Date.now())

function json(payload: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }] }
}

function failure(error: unknown) {
  let text: string
  if (error instanceof ZodError) {
    text = `Dados inválidos: ${JSON.stringify(fieldErrors(error))}`
  } else if (error instanceof ConflictError) {
    text = `${error.message}\nO registro mudou depois que você leu. Leia de novo (money_transactions) para pegar o updatedAt atual e repita, se ainda fizer sentido.`
  } else if (error instanceof SetupError || error instanceof AuthRequiredError) {
    text = `Sem acesso aos dados: ${error.message}`
  } else if (error instanceof InputError || error instanceof NotFoundError) {
    text = error.message
  } else {
    text = `Falha: ${error instanceof Error ? error.message : String(error)}`
  }
  return { content: [{ type: 'text' as const, text }], isError: true }
}

/** Envolve um handler: escopo do usuário + erro vira `isError`, nunca resposta vazia. */
function tool<A>(fn: (args: A) => Promise<unknown>) {
  return async (args: A) => {
    try {
      return json(await scoped(() => fn(args)))
    } catch (error) {
      return failure(error)
    }
  }
}

const UNITS =
  'Valores na MOEDA DA CONTA — reais na quase totalidade (número com até 2 casas, ex.: 12.5 = R$ 12,50); conta em ' +
  'USD fala em dólares. Totais (patrimônio, relatórios) sempre em reais. Vale na leitura e na escrita. ' +
  'Datas AAAA-MM-DD no fuso de São Paulo. '

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('Data AAAA-MM-DD.')
const idOf = (what: string) => z.string().min(1).describe(`ID ${what} (veja money_catalog).`)
const kind = z
  .enum(['income', 'expense', 'transfer', 'adjustment'])
  .describe(
    'income = receita, expense = despesa (valor sempre positivo). transfer = de accountId para toAccountId ' +
      '(pagar fatura é transferência para o cartão; use money_pay_card). adjustment = correção de saldo, valor COM sinal, ' +
      'não conta como receita/despesa nos relatórios.',
  )

// ---------------------------------------------------------------------------
// Leitura
// ---------------------------------------------------------------------------

server.registerTool(
  'money_overview',
  {
    title: 'Visão geral',
    description:
      'Ponto de partida. Saldo de cada conta ativa HOJE, patrimônio (ativos − dívidas), receitas/despesas do mês ' +
      'corrente e situação de cada cartão de crédito (fatura fechada em aberto, gasto em andamento, vencimento). ' +
      'Saldos são projeção dos lançamentos até hoje: parcelas e recorrências futuras já existem nos lançamentos mas NÃO ' +
      'entram no saldo (`futureTransactions` conta quantas são). Cartão com dívida tem saldo NEGATIVO. ' +
      'dueState: overdue (vencida), today, soon (≤3 dias), upcoming, none (nada a pagar). ' +
      UNITS,
    inputSchema: {},
  },
  tool(async () => q.overview(await getData(), today())),
)

server.registerTool(
  'money_catalog',
  {
    title: 'Contas, categorias e recorrências',
    description:
      'Cadastro completo com IDs — necessário antes de lançar ou editar (as ferramentas de escrita recebem IDs, não nomes). ' +
      'Contas com tipo, saldo de hoje e se estão arquivadas (arquivada não aceita lançamento novo). ' +
      'Categorias em dois níveis (pai › filha), separadas em despesa e receita; prefira a subcategoria mais específica ao lançar. ' +
      'Recorrências mensais com próxima data e se estão ativas (o app gera os lançamentos vencidos sempre que é aberto, e este servidor também, antes de responder). ' +
      UNITS,
    inputSchema: {},
  },
  tool(async () => q.catalog(await getData(), today())),
)

server.registerTool(
  'money_transactions',
  {
    title: 'Buscar lançamentos',
    description:
      'Lista lançamentos com filtros, do mais recente ao mais antigo. Sem from/to, busca o MÊS CORRENTE. ' +
      'Cada item traz `updatedAt`, exigido para editar ou excluir. `total` é quantos casaram; `shown`, quantos vieram (limite). ' +
      'Filtro por categoria inclui as subcategorias; por conta inclui transferências que entram nela. ' +
      UNITS,
    inputSchema: {
      from: date.optional().describe('Início (inclusive).'),
      to: date.optional().describe('Fim (inclusive).'),
      accountId: z.string().optional().describe('Só desta conta (origem ou destino).'),
      categoryId: z.string().optional().describe('Só desta categoria (e das filhas).'),
      kind: kind.optional(),
      text: z.string().optional().describe('Trecho da descrição, etiqueta ou nome da categoria (sem diferenciar acento/maiúscula).'),
      minAmount: z.number().optional().describe('Valor mínimo, em reais (absoluto).'),
      maxAmount: z.number().optional().describe('Valor máximo, em reais (absoluto).'),
      limit: z.number().int().min(1).max(500).optional().describe('Máximo de itens (padrão 100).'),
    },
  },
  tool(async (f) => q.searchTransactions(await getData(), f, today())),
)

server.registerTool(
  'money_report',
  {
    title: 'Relatório do mês ou do ano',
    description:
      'period AAAA-MM: receitas, despesas e saldo do mês, com despesas e receitas por categoria (subcategorias somam no pai; ' +
      '`share` é a fração do total). period AAAA: os 12 meses com receitas, despesas, saldo e patrimônio no fim de cada mês. ' +
      'Transferências e ajustes NÃO são receita nem despesa; lançamentos com excludeFromReports ficam de fora. ' +
      UNITS,
    inputSchema: { period: z.string().regex(/^\d{4}(-\d{2})?$/).describe('AAAA-MM ou AAAA.') },
  },
  tool(async ({ period }) => q.periodReport(await getData(), period)),
)

server.registerTool(
  'money_card',
  {
    title: 'Faturas de um cartão',
    description:
      'Situação e faturas de um cartão de crédito. Compra entra na fatura pelo dia de fechamento; pagamentos são ' +
      'transferências PARA o cartão e abatem as faturas da mais antiga para a mais nova (status open/partial/paid). ' +
      '`closedUnpaid` é o que já fechou e falta pagar — é o valor a sugerir em money_pay_card. ' +
      UNITS,
    inputSchema: {
      cardId: idOf('do cartão de crédito'),
      last: z.number().int().min(1).max(60).optional().describe('Quantas faturas recentes (padrão 6).'),
    },
  },
  tool(async ({ cardId, last }) => q.cardReport(await getData(), cardId, today(), last)),
)

server.registerTool(
  'money_check',
  {
    title: 'Verificar os dados',
    description:
      'Procura o que precisa de atenção: registros que não puderam ser lidos (com o motivo), ' +
      'recorrências ativas com próxima data no passado (a recuperação ao abrir falhou), ' +
      'cartões vencidos ou vencendo, receitas/despesas sem categoria nos últimos 90 dias, possíveis duplicados ' +
      '(mesma data, conta, tipo, valor e descrição) e contas arquivadas que ainda têm saldo. ' +
      'Duplicado é SUSPEITA: confirme com a pessoa antes de excluir. Lê os dados de novo. ' +
      UNITS,
    inputSchema: {},
  },
  tool(async () => q.checkData(await getData({ fresh: true }), today())),
)

// ---------------------------------------------------------------------------
// Escrita
// ---------------------------------------------------------------------------

const WRITE_NOTE =
  'Grava no banco do app (fonte de verdade). Confirme com a pessoa valores, conta e categoria ' +
  'quando houver ambiguidade. '

server.registerTool(
  'money_create_transaction',
  {
    title: 'Novo lançamento',
    description:
      WRITE_NOTE +
      'Cria um lançamento. `installments` > 1 (só despesa) divide em parcelas mensais — o valor informado é o TOTAL da compra. ' +
      '`repeatMonthly` cria também uma recorrência mensal a partir desta data. Em cartão de crédito, a compra cai na fatura ' +
      'pela data. Conta arquivada é recusada. CÂMBIO é transferência entre contas de moedas diferentes (veja `currency` ' +
      'em money_catalog): `amount` é o que SAI, na moeda da origem, e `toAmount` (obrigatório) o que ENTRA, na moeda do ' +
      'destino — a taxa é a razão entre os dois. ' +
      UNITS,
    inputSchema: {
      kind,
      date,
      accountId: idOf('da conta (origem, se transferência)'),
      toAccountId: z.string().optional().describe('Só transfer: ID da conta destino.'),
      categoryId: z.string().optional().describe('Só income/expense: ID da categoria do mesmo tipo.'),
      amount: z.number().describe('Valor na moeda da conta (reais, numa conta em BRL). Positivo; só adjustment aceita negativo.'),
      toAmount: z.number().optional().describe('Só câmbio: quanto entrou no destino, na moeda dele.'),
      description: z.string().max(200).optional(),
      tags: z.array(z.string()).max(10).optional(),
      excludeFromReports: z.boolean().optional().describe('Fora de relatórios e gráficos (ex.: reembolso, resgate). Não muda saldo.'),
      installments: z.number().int().min(1).max(60).optional().describe('Parcelas (padrão 1).'),
      repeatMonthly: z.boolean().optional().describe('Também cria recorrência mensal.'),
    },
  },
  tool(async (args) => {
    const saved = await commands.createTransactions(createTransactionSchema.parse(args))
    const data = await getData()
    return {
      created: saved.transactions.map((s) => q.transactionView(s.transaction, data)),
      recurrence: saved.recurrence ? q.recurrenceView(saved.recurrence, data) : null,
    }
  }),
)

server.registerTool(
  'money_update_transaction',
  {
    title: 'Editar lançamento',
    description:
      WRITE_NOTE +
      'Edita UM lançamento: informe só os campos que mudam; o resto fica como está. Numa compra parcelada, muda só aquela ' +
      'parcela. `expectedUpdatedAt` vem de money_transactions; se a linha foi alterada depois, a edição é recusada. ' +
      UNITS,
    inputSchema: {
      id: z.string().min(1).describe('ID do lançamento.'),
      expectedUpdatedAt: z.string().describe('updatedAt lido em money_transactions.'),
      kind: kind.optional(),
      date: date.optional(),
      accountId: z.string().optional(),
      toAccountId: z.string().nullable().optional().describe('null remove.'),
      categoryId: z.string().nullable().optional().describe('null remove.'),
      amount: z.number().optional(),
      toAmount: z.number().nullable().optional().describe('Só câmbio: quanto entrou no destino, na moeda dele.'),
      description: z.string().max(200).optional(),
      tags: z.array(z.string()).max(10).optional(),
      excludeFromReports: z.boolean().optional(),
    },
  },
  tool(async ({ id, expectedUpdatedAt, ...patch }) => {
    const data = await getData({ fresh: true })
    const current = data.transactions.find((t) => t.id === id)
    if (!current) throw new NotFoundError(`Lançamento ${id} não existe (excluído?).`)
    const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))
    const input = updateTransactionSchema.parse({ ...q.transactionInput(current, data.stamps.get(id) ?? ''), ...defined, expectedUpdatedAt })
    const res = await commands.updateTransaction(id, input)
    return { updated: q.transactionView(res.transaction, await getData()) }
  }),
)

server.registerTool(
  'money_delete_transaction',
  {
    title: 'Excluir lançamento',
    description:
      WRITE_NOTE +
      'Exclusão LÓGICA de um lançamento: o registro fica marcado como excluído. ' +
      'Numa compra parcelada, exclui só aquela parcela. Confirme com a pessoa antes.',
    inputSchema: {
      id: z.string().min(1).describe('ID do lançamento.'),
      expectedUpdatedAt: z.string().describe('updatedAt lido em money_transactions.'),
    },
  },
  tool(async ({ id, expectedUpdatedAt }) => {
    await commands.deleteTransaction(id, expectedUpdatedAt)
    return { deleted: id }
  }),
)

server.registerTool(
  'money_pay_card',
  {
    title: 'Pagar fatura',
    description:
      WRITE_NOTE +
      'Registra o pagamento de fatura: transferência de fromAccountId para o cartão. Abate as faturas da mais antiga para a ' +
      'mais nova. Para pagar tudo o que fechou, use `closedUnpaid` de money_card. ' +
      UNITS,
    inputSchema: {
      cardId: idOf('do cartão'),
      fromAccountId: idOf('da conta de onde sai o dinheiro'),
      date,
      amount: z.number().describe('Valor pago, em reais, positivo.'),
    },
  },
  tool(async (args) => {
    const saved = await commands.payCard(payCardSchema.parse(args))
    const data = await getData()
    return { created: saved.transactions.map((s) => q.transactionView(s.transaction, data)) }
  }),
)

server.registerTool(
  'money_update_recurrence',
  {
    title: 'Editar recorrência',
    description:
      WRITE_NOTE +
      'Muda uma recorrência mensal: valor, descrição, próxima data, término ou ativa/desativa. Informe só o que muda. ' +
      'Não altera lançamentos já gerados. `expectedUpdatedAt` vem de money_catalog. ' +
      UNITS,
    inputSchema: {
      id: z.string().min(1).describe('ID da recorrência.'),
      expectedUpdatedAt: z.string().describe('updatedAt lido em money_catalog.'),
      amount: z.number().optional(),
      description: z.string().max(200).optional(),
      nextDate: date.optional(),
      endDate: date.nullable().optional().describe('null = sem término.'),
      active: z.boolean().optional().describe('false encerra a recorrência.'),
    },
  },
  tool(async ({ id, expectedUpdatedAt, ...patch }) => {
    const data = await getData({ fresh: true })
    const current = data.recurrences.find((r) => r.id === id)
    if (!current) throw new NotFoundError(`Recorrência ${id} não existe.`)
    const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))
    const base = q.recurrenceInput(current, !data.inactiveRecurrenceIds.has(id), data.stamps.get(id) ?? '')
    const res = await commands.updateRecurrence(id, updateRecurrenceSchema.parse({ ...base, ...defined, expectedUpdatedAt }))
    return { updated: q.recurrenceView(res.recurrence, await getData()) }
  }),
)

server.registerTool(
  'money_save_account',
  {
    title: 'Criar ou editar conta',
    description:
      WRITE_NOTE +
      'Sem `id`, cria a conta (name e kind obrigatórios; credit_card exige closingDay e dueDay; `initialBalance` vira um ' +
      'ajuste de saldo na data de hoje). Com `id`, edita só os campos informados — renomear atualiza os lançamentos que ' +
      'citam a conta. `archived: true` arquiva (some das listas, histórico continua). ' +
      UNITS,
    inputSchema: {
      id: z.string().optional().describe('ID para editar; omita para criar.'),
      name: z.string().max(80).optional(),
      kind: z
        .enum(['cash', 'account', 'credit_card', 'debit_card', 'savings', 'loan', 'prepaid', 'investment', 'overdraft', 'insurance', 'other'])
        .optional(),
      closingDay: z.number().int().min(1).max(31).nullable().optional().describe('credit_card: dia de fechamento.'),
      dueDay: z.number().int().min(1).max(31).nullable().optional().describe('credit_card: dia de vencimento.'),
      linkedAccountId: z.string().nullable().optional().describe('debit_card: conta onde as compras são debitadas.'),
      archived: z.boolean().optional(),
      initialBalance: z.number().optional().describe('Só na criação: saldo inicial, na moeda da conta.'),
      currency: z
        .enum(['BRL', 'USD'])
        .optional()
        .describe('Moeda da conta (padrão BRL). Só muda enquanto a conta não tem lançamentos. Cartão só em BRL.'),
    },
  },
  tool(async ({ id, ...patch }) => {
    const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))
    let input
    if (id) {
      const data = await getData({ fresh: true })
      const current = data.accounts.find((a) => a.id === id)
      if (!current) throw new NotFoundError(`Conta ${id} não existe.`)
      input = accountInputSchema.parse({ ...q.accountInput(current, data.archivedAccountIds.has(id)), ...defined })
    } else {
      input = accountInputSchema.parse(defined)
    }
    const res = await commands.saveAccount(input, id ?? null)
    return { saved: q.catalog(await getData(), today()).accounts.find((a) => a.id === res.id) ?? res }
  }),
)

server.registerTool(
  'money_save_category',
  {
    title: 'Criar ou editar categoria',
    description:
      WRITE_NOTE +
      'Sem `id`, cria (name e type obrigatórios; `parentId` cria subcategoria — só dois níveis, pai do mesmo tipo). ' +
      'Com `id`, edita só os campos informados; renomear atualiza os lançamentos que citam a categoria. ' +
      '`archived: true` arquiva.',
    inputSchema: {
      id: z.string().optional().describe('ID para editar; omita para criar.'),
      name: z.string().max(60).optional(),
      type: z.enum(['income', 'expense']).optional(),
      parentId: z.string().nullable().optional().describe('Categoria pai (de primeiro nível); null = primeiro nível.'),
      archived: z.boolean().optional(),
    },
  },
  tool(async ({ id, ...patch }) => {
    const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))
    let input
    if (id) {
      const data = await getData({ fresh: true })
      const current = data.categories.find((c) => c.id === id)
      if (!current) throw new NotFoundError(`Categoria ${id} não existe.`)
      input = categoryInputSchema.parse({ ...q.categoryInput(current, data.archivedCategoryIds.has(id)), ...defined })
    } else {
      input = categoryInputSchema.parse(defined)
    }
    const res = await commands.saveCategory(input, id ?? null)
    const data = await getData()
    const c = data.categories.find((x) => x.id === res.id)
    return { saved: c ? { ...c, path: q.categoryPath(data.categories, c.id), archived: data.archivedCategoryIds.has(c.id) } : res }
  }),
)

await server.connect(new StdioServerTransport())
