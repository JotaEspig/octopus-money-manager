# Comportamento — `src/app/investimentos/`

## A decisão que define esta pasta

**Os números vêm de `src/investments/domain/`, nunca da tela.** A tela
**Estatísticas** (`estatisticas/`, pedida em 2026-12-26 como o antigo Painel da
planilha "mais bonito e refinado") não calcula nada: `/api/investimentos/stats`
chama `loadInvestmentStats` (`src/investments/data/stats.ts`), que só junta
funções do domínio — as mesmas do MCP. Número novo na tela = função nova no
domínio, com teste.

O que a tela mostra: patrimônio, resultado, rentabilidade × CDI (acumulada em %
e "mesmo dinheiro no CDI" em R$, 12 meses e desde o início, CAGR e XIRR),
alocação por classe e por objetivo contra a meta (desvio e rendimento por
janela), aportes/vendas/proventos por mês, exposição por moeda, concentração
nas 5 maiores, patrimônio × aportado e a tabela de posições (ordenável, filtro
por classe). Tem "Ocultar valores" (classe CSS `money`); percentuais
continuam visíveis.

Detalhes de apresentação que são regra:

- Com histórico mais curto que a janela, total, 5 anos e 12 meses coincidem
  (`categoryReturns`): o seletor de janela some e a tela diz por quê.
- O fluxo mensal começa no primeiro mês com operação (mínimo 6 meses).
- Renda fixa não mostra quantidade, preço médio nem cotação (são unidades de
  R$ 1, sem leitura útil).

A tela **Operações** continua um livro-caixa: cadastrar operação, conferir o
que entrou, desfazer erro de digitação, exportar. Toda operação nova exige a
**conta da corretora**: uma conta do tipo Investimento do Finanças, sem valor
pré-escolhido (repete a da operação anterior, que foi escolhida). Desfazer a
operação também desfaz o efeito no caixa (`docs/domain.md`, "Caixa da
corretora"). A tela **Cadastro** edita o que antes se editava na planilha:
metas, ativos (nome, objetivo, bolsa) e contratos de renda fixa. A corretora
não é mais do ativo: sai das contas das operações dele (a exportação mostra
assim). Ticker e classe não mudam (são a chave das
operações). Mudar bolsa, objetivo, taxa ou indexador refaz o histórico desde a
1ª operação daquele ativo (`src/investments/data/commands.ts`).

A **Visão geral** (`src/app/visao-geral/`, regra em `docs/overview.md`) usa só
o TOTAL da carteira e a divisão por classe, lidos de `loadPortfolio`, mais o
histórico diário (`docs/data.md`).

## Convenções das rotas

Toda rota precisa de:

```ts
export const runtime = 'nodejs'      // libSQL e googleapis não rodam no edge
export const dynamic = 'force-dynamic'
```

Erro sempre volta por `errorResponse` (`@/investments/lib/api`, que estende o de `@/lib/api`), que traduz o tipo em status
e mensagem acionável — 503 com `setup: true` quando é configuração, 422 com
`fields` quando é validação. Nunca deixe vazar "Internal Server Error" quando a
causa é configuração.

Validação com os schemas de `@/investments/lib/schemas`, os MESMOS que o formulário usa: o
que a interface recusa, a rota também recusa. Uma chamada por curl não pode
gravar o que o form não deixaria.

## Convenções da interface

**Acesso pelo login com Google**, o mesmo da área de Finanças (`docs/auth.md`).
Cada rota pega banco e usuário com `currentUser()` (`src/server/request.ts`);
sem login vira 401 e o `InvestmentsShell` mostra o login no lugar.

**A moeda vem do ativo, nunca é campo solto.** Deixá-la separada só criaria a
chance de cadastrar compra de AAPL em reais. Pelo mesmo motivo o câmbio some
quando a operação já é em BRL.

**Desfazer é para erro de digitação**, não para registrar venda — para isso
existe o tipo `sell`. Por isso o botão só aparece nas operações recentes.

**Falha de peça secundária não derruba a tela.** A lista de abas do seletor de
CSV, por exemplo, falha em silêncio e apenas some — não vira erro de página.
