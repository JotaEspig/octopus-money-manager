@AGENTS.md

# Octopus — mapa do projeto

Finanças pessoais (estilo Money Manager, da Realbyte) **e** carteira de
investimentos num app só. Os dados ficam num **banco SQLite próprio**
(`data/octopus.db`, libSQL + Drizzle); o Google entra no login e, opcional, no
backup no Drive. Menu principal: **Visão geral** (só leitura, as duas áreas),
**Finanças** e **Investimentos**.

Até 2026-12-26 a fonte de verdade eram duas planilhas do Google Sheets; a
história está em `docs/plano-migracao-banco.md` e o código da época na tag git
`ultima-versao-com-planilha`. O repositório `octopus-investments-manager` foi
absorvido aqui e está arquivado.

| Pasta | Papel |
|---|---|
| `src/domain/` | Regras de FINANÇAS — autoridade sobre os números (saldos, cartão, relatórios, recorrências) |
| `src/investments/` | Módulo de INVESTIMENTOS: `domain/` (autoridade: preço médio, renda fixa, rentabilidade, patrimônio por dia), `data/` (leitura e escrita no banco), `lib/`, `components/` |
| `src/overview/` | Visão geral: soma as duas autoridades, sem recalcular |
| `src/db/` | Banco: tabelas (`schema.ts`), conexão, repositórios; migrações em `drizzle/` |
| `src/market/` | Cotações (Yahoo, brapi), CDI/IPCA/PTAX (Banco Central), sincronização incremental |
| `src/backup/` | Backup opcional no Google Drive |
| `src/server/` | Sessão, `request.ts` (`currentUser`/`withData`), recuperação ao abrir (`catch-up.ts`), regras de escrita (`plan.ts`, `catalog-plan.ts`) e execução (`commands.ts`), importação (`import-db.ts`) |
| `src/auth/` | Cliente OAuth do Google e login da linha de comando |
| `src/import/` | Leitor do backup `.mmbak` do Money Manager |
| `src/exchange/` | Formato de troca JSON das finanças: contrato público, validação |
| `src/app/` | `/` menu principal, `visao-geral/`, `financas/`, `investimentos/`, rotas de API |
| `src/components/` | Componentes de finanças + compartilhados (`connect-screens.tsx`, `side-shell.tsx`, `charts.tsx`, `drive-card.tsx`) |
| `src/lib/` | Dinheiro (centavos), datas, schemas de entrada, erros, rótulos das áreas |
| `scripts/` | `import:check`, `auth:login`, `ui:snapshot` |
| `mcp/` | `server.ts` (finanças, lê e grava) e `investments.ts` (carteira, só leitura) |
| `.claude/` | Agente `consultor-investimentos` e skills (fonte; `./install.sh` instala) |
| `docs/` | Regras de negócio, por assunto; `docs/investments/` para o módulo |

| Arquivo | Assunto |
|---|---|
| `docs/data.md` | **O banco**: regras de schema/migração, projeções, recuperação ao abrir, mercado, backup |
| `docs/app.md` | Menu principal e áreas; o app de finanças: decisões, fluxo, escrita, conflito, telas, como ver o visual |
| `docs/overview.md` | Visão geral: o que soma, de onde vem cada número |
| `docs/auth.md` | Login com Google, sessão, escopos, Drive incremental, CLI |
| `docs/domain.md` | Finanças: saldos, cartão e fatura, parcelas, transferências |
| `docs/import.md` | Formato do `.mmbak` e como conferir |
| `docs/exchange.md` | Formato JSON de exportação/importação |
| `docs/mcp.md` | Servidores MCP |
| `docs/ideas.md` | Ideias discutidas e deliberadamente NÃO implementadas (orçamento) |
| `docs/plano-migracao-banco.md` | Registro da decisão e das fases da saída das planilhas (concluída) |
| `docs/investments/*.md` | Investimentos: `domain` (preço médio, renda fixa, IR, XIRR, patrimônio por dia), `app`, `lib`, `mcp` |

## Princípios

- **Mudança no banco = migração versionada.** Editou `src/db/schema.ts`, rode
  `npm run db:generate` e versione o arquivo novo em `drizzle/`.
  `src/db/schema.test.ts` falha se o schema andar sem migração. Migração
  commitada não se edita; corrige-se com outra. Nunca sugira apagar o banco
  para resolver versão — ele guarda anos de lançamentos e aportes.
- Ledger é append-mostly; **saldo, fatura, posição e histórico do patrimônio
  são projeções** (o histórico diário é cache recalculável).
- Identidade por **ID**; exclusão **lógica**; **conflito otimista** por
  `updated_at` (app e MCP gravam no mesmo banco).
- Os números vêm do domínio (`src/domain/`, `src/investments/domain/`) — tela,
  Visão geral e MCP nunca calculam por conta própria. Regra nova = função pura
  com teste.
- Nada roda com o app fechado: a **recuperação ao abrir** (`ensureCaughtUp`) põe
  recorrências, cotações e histórico em dia. Algo retroativo suja o histórico
  a partir da data dele (`markHistoryDirty`).

## Pedidos comuns

| Pedido | Onde |
|---|---|
| Campo novo num registro | `src/db/schema.ts` + `npm run db:generate` → repositório em `src/db/` → tipo do domínio → schema de entrada (`src/lib/schemas.ts` ou `src/investments/lib/schemas.ts`) → tela; se for dado do usuário, conferir `USER_TABLES` em `src/backup/backup.ts` |
| Tabela nova do usuário | Idem, com `user_id` e chave `(user_id, id)`; entra em `USER_TABLES` do backup |
| Novo tipo de ativo | `src/investments/domain/types.ts` → `src/investments/lib/schemas.ts` → `src/market/tickers.ts` (se tiver bolsa nova) → `mcp/investments.ts` |
| Nova regra de cálculo | `src/domain/` ou `src/investments/domain/`, com teste |
| Número novo em Estatísticas | Função pura no domínio → `src/investments/data/stats.ts` → `stats-view.tsx` |
| Nova fonte de cotação | `src/market/` (parser testado com resposta gravada em `fixtures/`) → `sync.ts` |
| Nova ferramenta para o agente | `mcp/server.ts` (finanças) ou `mcp/investments.ts` (só leitura) |

## Convenção de commit

`tipo(escopo opcional): mensagem` — tipos `feat`, `fix`, `refactor`, `docs`,
`test`, `chore`; mensagem em português, minúscula, sem ponto final.

## Testes e execução

`npm test` (sem rede: domínio, banco em memória, mercado com respostas
gravadas, backup com Drive falso) e `npm run typecheck`.
`npm run dev` sobe o app em 127.0.0.1:3000 (abrir o banco aplica as migrações;
servidor aberto antes de uma migração nova precisa ser reiniciado).
`npm run ui:snapshot` tira screenshots (precisa de `npm run auth:login` uma vez).
Configuração do cliente OAuth em `.env.local`; banco em `data/`; token da CLI
em `secrets/` (todos fora do git).
