# Comportamento — `src/app/investimentos/`

## A decisão que define esta pasta

**Os números vêm de `src/investments/domain/`, nunca da tela.** A planilha tem o
Painel (fórmulas); o app tem a tela **Estatísticas** (`estatisticas/`), pedida
pelo usuário em 2026-12-26 como o Painel "mais bonito e refinado". Para os dois
não divergirem, a tela não calcula nada: `/api/investimentos/stats` chama
`loadInvestmentStats` (`src/investments/sheets/stats.ts`), que só junta funções
do domínio — as mesmas do MCP e as que `inv:verify` compara com o Painel. Número
novo na tela = função nova no domínio, com teste.

O que a tela mostra: patrimônio, resultado, rentabilidade × CDI (acumulada em %
e "mesmo dinheiro no CDI" em R$, 12 meses e desde o início, CAGR e XIRR),
alocação por classe e por objetivo contra a meta (desvio e rendimento por
janela), aportes/vendas/proventos por mês, exposição por moeda, concentração
nas 5 maiores, patrimônio × aportado e a tabela de posições (ordenável, filtro
por classe). Tem "Ocultar valores" (classe CSS `money`), como o modo
privacidade do Painel; percentuais continuam visíveis.

Detalhes de apresentação que são regra:

- Com histórico mais curto que a janela, total, 5 anos e 12 meses coincidem
  (`categoryReturns`): o seletor de janela some e a tela diz por quê.
- O fluxo mensal começa no primeiro mês com operação (mínimo 6 meses).
- Renda fixa não mostra quantidade, preço médio nem cotação (são unidades de
  R$ 1, sem leitura útil).

A tela **Operações** continua um livro-caixa: cadastrar operação, conferir o
que entrou, desfazer erro de digitação, exportar.

A **Visão geral** (`src/app/visao-geral/`, regra em `docs/overview.md`) usa só
o TOTAL da carteira e a divisão por classe, lidos de `loadPortfolio`, mais o
histórico já gravado na aba Histórico.

## Convenções das rotas

Toda rota que fala com o Sheets precisa de:

```ts
export const runtime = 'nodejs'      // googleapis não roda no edge
export const dynamic = 'force-dynamic'
```

Erro sempre volta por `errorResponse` (`@/investments/lib/api`, que estende o de `@/lib/api`), que traduz o tipo em status
e mensagem acionável — 503 com `setup: true` quando é configuração, 422 com
`fields` quando é validação. Nunca deixe vazar "Internal Server Error" quando a
causa é um compartilhamento esquecido.

Validação com os schemas de `@/investments/lib/schemas`, os MESMOS que o formulário usa: o
que a interface recusa, a rota também recusa. Uma chamada por curl não pode
gravar o que o form não deixaria.

## Convenções da interface

**Acesso pelo login com Google**, o mesmo da área de Finanças (`docs/auth.md`).
Cada rota pega a planilha da sessão com `investmentsSheets()`
(`src/server/request.ts`); sem login vira 401 e sem planilha vira 409 com
`needs: 'spreadsheet'`, e o `InvestmentsShell` mostra a tela certa no lugar.
Não há mais service account nem `.env` com ID de planilha.

**A moeda vem do ativo, nunca é campo solto.** Deixá-la separada só criaria a
chance de cadastrar compra de AAPL em reais. Pelo mesmo motivo o câmbio some
quando a operação já é em BRL.

**Desfazer é para erro de digitação**, não para registrar venda — para isso
existe o tipo `sell`. Por isso o botão só aparece nas operações recentes.

**Falha de peça secundária não derruba a tela.** A lista de abas do seletor de
CSV, por exemplo, falha em silêncio e apenas some — não vira erro de página.
