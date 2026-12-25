# `mcp/` — o servidor que o agente usa

Comportamento está em [`docs/mcp.md`](../docs/mcp.md). Este arquivo só mapeia.

- `server.ts`: registra as ferramentas `money_*` e trata erro. Fino de propósito.
- Consultas: `src/server/queries.ts` (puras, testadas).
- Escrita: `src/server/commands.ts` + schemas de `src/lib/schemas.ts` — as mesmas do app.

**Nunca grave linha direto daqui.** Escrita nova passa por `commands.ts`.
