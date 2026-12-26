# `src/app/investimentos/` — telas da área de Investimentos

Comportamento e convenções estão em [`docs/investments/app.md`](../../../docs/investments/app.md),
não aqui. Este arquivo só mapeia.

## O que tem aqui

| Caminho | O que é |
|---|---|
| `layout.tsx` | Casca da área (`InvestmentsShell`): confere login/planilha, menu lateral |
| `page.tsx` | Operações: o livro-caixa (cadastrar, conferir, desfazer, exportar) |
| `estatisticas/` | Estatísticas: o Painel refinado (`src/investments/components/stats-view.tsx`) |
| `planilha/` | Diagnóstico, (re)instalação da estrutura e do Apps Script |

Rotas de API ficam em `src/app/api/investimentos/`:

| Caminho | O que é |
|---|---|
| `trades/`, `trades/[id]/` | CRUD de operações |
| `assets/` | Ativos e contratos de renda fixa para o formulário |
| `fx/` | Cotação de câmbio (PTAX) |
| `portfolio/`, `portfolio/performance/` | Leitura da carteira |
| `stats/` | Tudo da tela Estatísticas (`src/investments/sheets/stats.ts`) |
| `export/` | Snapshot JSON/CSV |
| `sheet/` | Diagnóstico (GET) e instalação da estrutura (POST) |
| `sheet/script/` | Instala/atualiza o Apps Script pela API |

Toda rota pega a planilha por `investmentsSheets()` (`src/server/request.ts`),
que lê a sessão do login com Google. Criar/escolher a planilha é
`/api/spreadsheet` com `module: 'investments'`.

Componentes ficam em `src/investments/components/` (`form.tsx`,
`trade-form.tsx`, `export-panel.tsx`, `shell.tsx`, `investments-shell.tsx`).

## Pedidos comuns

**Novo campo no formulário de operação**: `src/investments/lib/schemas.ts` →
`src/investments/components/trade-form.tsx` → rota em `api/investimentos/trades/`.

**Nova rota de API**: seguir convenções em `docs/investments/app.md`.

**Novo número ou gráfico em Estatísticas**: função pura em `src/investments/domain/`
(com teste) → `loadInvestmentStats` → `stats-view.tsx`. Nunca calcule na tela.
O total consolidado com finanças é a Visão geral (`src/app/visao-geral/`).
