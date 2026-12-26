# `mcp/` — os servidores que o agente usa

Comportamento está em [`docs/mcp.md`](../docs/mcp.md) (finanças) e
[`docs/investments/mcp.md`](../docs/investments/mcp.md) (carteira). Este arquivo só mapeia.

- `server.ts` — **money-manager**, lê e grava: ferramentas `money_*`.
  Consultas em `src/server/queries.ts` (puras, testadas); escrita em
  `src/server/commands.ts` + schemas de `src/lib/schemas.ts` — as mesmas do app.
  **Nunca grave linha direto daqui.**
- `investments.ts` — **carteira**, SOMENTE leitura: `portfolio_summary`,
  `portfolio_positions`, `portfolio_asset`, `portfolio_trades`,
  `portfolio_performance`, `portfolio_evolution`. Cálculo em
  `src/investments/domain/`. Campo novo em `src/investments/domain/types.ts`:
  confira se as tools precisam expô-lo.

Os dois abrem o banco local (`getDb`), com o usuário de `localUserId`, e põem o
dia em dia (`ensureCaughtUp`) antes de responder. Não usam login do Google.
