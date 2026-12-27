# `src/investments/data/` — investimentos no banco

Comportamento em [`docs/data.md`](../../../docs/data.md). Este arquivo só mapeia.

| Arquivo | O que é |
|---|---|
| `load.ts` | `loadPortfolio` (carteira de hoje), `loadValuationInput` (entrada do cálculo diário), `readPerformanceSeries` (histórico semanal + CDI) |
| `commands.ts` | Registrar/desfazer operação, editar ativo e contrato, metas — marcando o histórico para refazer |
| `stats.ts` | Junta o domínio para a tela Estatísticas (sem calcular nada) |
| `tables.ts` | Exportação: uma tabela por assunto (CSV) ou todas (JSON) |
