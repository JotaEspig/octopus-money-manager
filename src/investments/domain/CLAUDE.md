# `src/investments/domain/` — as regras de negócio

Regras e comportamento estão em [`docs/investments/domain.md`](../../../docs/investments/domain.md), não
aqui. Este arquivo só mapeia.

## O que tem aqui

| Arquivo | Responsabilidade |
|---|---|
| `types.ts` | `ASSET_CLASSES`, `ASSET_CLASS_LABELS`, moedas, objetivo do ativo |
| `average-cost.ts` | Preço médio e posição a partir das operações |
| `positions.ts` | Agrega posições por classe |
| `fixed-income.ts` | Marcação na curva |
| `returns.ts` | XIRR, retorno simples, nativo vs. BRL |
| `valuation.ts` | Patrimônio em qualquer dia (histórico recalculado), renda fixa indexada, desdobramentos |
| `performance.ts` | Evolução × CDI: série do gráfico (rentabilidade acumulada), linha "mesmo dinheiro no CDI" do MCP, rentabilidade ponderada pelo tempo, CAGR |
| `insights.ts` | Leituras extras da tela Estatísticas: fluxo mensal (compras, vendas, proventos), exposição por moeda, concentração |

Cada um tem seu `.test.ts` ao lado.

## Pedidos comuns

**Novo tipo de ativo**: começa em `types.ts` (`ASSET_CLASSES`,
`ASSET_CLASS_LABELS`). Depois `src/investments/lib/schemas.ts`,
`src/market/tickers.ts` (se tiver bolsa nova) e `mcp/investments.ts` — ver a
tabela de pedidos comuns no `CLAUDE.md` da raiz.

**Nova regra de cálculo**: com teste. Tudo que mostra número lê daqui.
