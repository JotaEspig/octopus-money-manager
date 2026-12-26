# `src/db/` — o banco do app (SQLite via libSQL + Drizzle)

Regras e comportamento em [`docs/data.md`](../../docs/data.md).
Este arquivo só mapeia.

| Arquivo | O que é |
|---|---|
| `schema.ts` | Todas as tabelas: conta do usuário, finanças, investimentos, dados de mercado |
| `client.ts` | `openDb` (aplica migrações de `drizzle/`, liga FKs e WAL) e `openTestDb` (memória) |
| `finance.ts` | Finanças nos tipos de `src/domain/` (`FinanceData` tem a forma de `SheetData`) |
| `investments.ts` | Investimentos nos tipos de `src/investments/domain/` |
| `market.ts` | Dados de mercado (preços reais, desdobramentos, CDI, IPCA, câmbio) |
| `history.ts` | Histórico diário do patrimônio (cache) e o marcador da recuperação (`job_state`) |
| `instance.ts` | `getDb()`: a conexão única do processo |

## Regras

- **Mudou `schema.ts`? `npm run db:generate`** e versione o arquivo novo em
  `drizzle/`. `schema.test.ts` falha se o schema andar sem migração. Migração
  gerada nunca se edita depois de commitada; corrige-se com outra.
- Gravação em lote que cruza tabelas vai em `inTransaction` (FK adiada para o
  commit: dá para gravar um lançamento antes da categoria nova).
- Exclusão é lógica (`deleted_at`); `updated_at` é a base do conflito otimista.
- Dados de mercado não têm `user_id`: são públicos e compartilhados.
