# `apps-script/investments/` — o motor que roda dentro da planilha de investimentos

Comportamento está em [`docs/investments/apps-script.md`](../../docs/investments/apps-script.md), não
aqui. Este arquivo só mapeia.

## O que tem aqui

Um arquivo só: `Code.gs`, instalado pelo app via Apps Script API (`src/investments/sheets/script.ts`). Contém `dailyUpdate()` e suas etapas
(`refreshQuotes`, `fetchCdi`, `repriceFixedIncome`, `formatMixedCurrency`,
`snapshotWeekly`, `recordLastRun`), o backfill de histórico
(`backfillHistory`, `backfillClasses`, `backfillObjectives`),
`onOpenSafetyNet` e os menus manuais (`repairQuotes()` etc.).

## Pedidos comuns

**Novo tipo de ativo**: atualizar `CLASS_ORDER` na mesma posição de
`ASSET_CLASSES` em `src/investments/domain/types.ts`.

**Renomeou aba/coluna em `src/investments/sheets/schema.ts`**: repetir em `SHEETS` /
`CLASS_TOTAL_RANGES` aqui.

**Nova regra de cálculo de renda fixa**: espelhar de
`src/investments/domain/fixed-income.ts` para cá.
