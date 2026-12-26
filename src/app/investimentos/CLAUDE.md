# `src/app/investimentos/` — telas da área de Investimentos

Comportamento e convenções estão em [`docs/investments/app.md`](../../../docs/investments/app.md),
não aqui. Este arquivo só mapeia.

## O que tem aqui

| Caminho | O que é |
|---|---|
| `layout.tsx` | Casca da área (`InvestmentsShell`): confere o login, menu lateral |
| `page.tsx` | Operações: o livro-caixa (cadastrar, conferir, desfazer, exportar) |
| `estatisticas/` | Estatísticas: o Painel refinado (`src/investments/components/stats-view.tsx`) |
| `cadastro/` | Metas de alocação, edição de ativos e contratos (o que antes se editava na planilha) |

Rotas de API ficam em `src/app/api/investimentos/`:

| Caminho | O que é |
|---|---|
| `trades/`, `trades/[id]/` | CRUD de operações |
| `assets/` | Ativos e contratos de renda fixa para o formulário |
| `fx/` | Cotação de câmbio (PTAX) |
| `portfolio/`, `portfolio/performance/` | Leitura da carteira |
| `stats/` | Tudo da tela Estatísticas (`src/investments/data/stats.ts`) |
| `export/` | JSON com todas as tabelas, ou uma em CSV |
| `registry/`, `assets/[symbol]/`, `contracts/[symbol]/`, `targets/` | Cadastro |

Toda rota pega o banco e o usuário por `currentUser()` (`src/server/request.ts`),
que também põe o dia em dia (`ensureCaughtUp`). Leitura e escrita ficam em
`src/investments/data/` (`load.ts`, `commands.ts`, `stats.ts`, `tables.ts`).

Componentes ficam em `src/investments/components/` (`form.tsx`,
`trade-form.tsx`, `export-panel.tsx`, `shell.tsx`, `investments-shell.tsx`,
`stats-view.tsx`).

## Pedidos comuns

**Novo campo no formulário de operação**: `src/investments/lib/schemas.ts` →
`src/investments/components/trade-form.tsx` → `src/investments/data/commands.ts`
→ coluna em `src/db/schema.ts` (com `npm run db:generate`).

**Nova rota de API**: seguir convenções em `docs/investments/app.md`.

**Novo número ou gráfico em Estatísticas**: função pura em `src/investments/domain/`
(com teste) → `loadInvestmentStats` → `stats-view.tsx`. Nunca calcule na tela.
O total consolidado com finanças é a Visão geral (`src/app/visao-geral/`).
