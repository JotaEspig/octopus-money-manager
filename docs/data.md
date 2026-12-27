# Os dados: banco, recuperação ao abrir, mercado e backup

O app guarda tudo num banco **SQLite** (libSQL + Drizzle), um arquivo local
em `data/octopus.db` (fora do git). Finanças e investimentos ficam no mesmo
banco. A história de como se chegou aqui (as planilhas do Google, a prova de
viabilidade, as fases) está em `docs/plano-migracao-banco.md`; a última versão
com o código das planilhas está na tag git `ultima-versao-com-planilha`.

| Peça | Onde |
|---|---|
| Tabelas | `src/db/schema.ts` (mapa em `src/db/CLAUDE.md`) |
| Migrações | `drizzle/`, geradas por `npm run db:generate` |
| Leitura/gravação de finanças | `src/db/finance.ts` |
| Leitura/gravação de investimentos | `src/db/investments.ts`, `src/investments/data/` |
| Dados de mercado | `src/db/market.ts`, `src/market/` |
| Histórico do patrimônio (cache) | `src/db/history.ts`, `src/investments/domain/valuation.ts` |
| Recuperação ao abrir | `src/server/catch-up.ts` |
| Backup no Google Drive | `src/backup/` |

## Regras do banco

- **Mudança de schema = migração versionada.** Editou `src/db/schema.ts`,
  rode `npm run db:generate` e versione o arquivo novo em `drizzle/`.
  `src/db/schema.test.ts` falha se o schema andar sem migração. Migração
  commitada não se edita: corrige-se com outra. Abrir o banco aplica as
  pendentes sozinho (`openDb`), então um banco antigo nunca roda com código
  novo sem migrar. Servidor de desenvolvimento aberto ANTES da migração nova
  precisa ser reiniciado.
- **Dado do usuário tem `user_id`** e chave `(user_id, id)`: os IDs vieram da
  planilha e do `.mmbak` e se repetem entre pessoas. Dados de mercado não têm
  dono: são públicos e compartilhados.
- **Exclusão é lógica** (`deleted_at`) e **`updated_at` é a base do conflito
  otimista** — o app (várias abas) e o MCP gravam no mesmo banco.
- **Gravação que cruza tabelas** vai em `inTransaction` (chave estrangeira
  conferida só no commit).
- Finanças em **centavos inteiros**; investimentos em `real` (quantidade,
  preço, câmbio), como o domínio trabalha. Datas em texto `AAAA-MM-DD` no fuso
  do usuário.

## Saldo, posição e histórico são projeções

Nada disso é guardado como fonte de verdade:

- **Saldos e faturas** (`src/domain/`) saem dos lançamentos, a cada leitura.
  Conta em moeda estrangeira tem saldo nela; o que soma contas converte pela
  PTAX (`fx_rates`, buscada também para as moedas das contas).
  A conta de uma corretora soma também as operações ligadas a ela
  (`trades.account_id`), calculadas na leitura (`docs/domain.md`). A coluna
  `instruments.broker` é legado: só o `scripts/link-brokers.ts` lê.
- **Posição e valor da carteira de hoje** (`loadPortfolio` em
  `src/investments/data/load.ts`): quantidade do livro de operações, último
  fechamento guardado, última PTAX, renda fixa marcada na curva hoje.
- **Histórico diário do patrimônio** (`portfolio_snapshots` e `_parts`): um
  CACHE, recalculável a qualquer momento por `dailyValues` a partir das
  operações e dos dados de mercado. Gráficos e rentabilidade leem uma amostra
  semanal (o último dia de cada semana), como era a aba Histórico.
- A aba Histórico da planilha foi guardada como estava em `legacy_history`,
  só para auditoria.

## Recuperação ao abrir

Nada roda com o app fechado. Na **primeira requisição do dia** (e sempre que
algo retroativo suja o histórico), `ensureCaughtUp` põe tudo em dia, na ordem:

1. **Recorrências** vencidas até hoje (`src/domain/recurrences.ts`, porte do
   antigo Apps Script): ID `<regra>_<data>_1`; ocorrência que já existe —
   inclusive excluída — não volta.
2. **Mercado** (`src/market/sync.ts`): só o que falta.
3. **Histórico**: do último dia calculado (ou do ponto sujo) até hoje.

O marcador fica em `job_state` (`done_until`, `dirty_from`). Rodar duas vezes
dá o mesmo resultado; se falhar no meio, o marcador não anda. Sem internet, o
app segue com o que tem (pontos com preço velho saem `estimated`).

**O que suja o histórico:** operação nova ou desfeita (a data dela), mudança
de bolsa/objetivo de ativo ou de taxa/indexador de contrato (a 1ª operação),
e IPCA publicado substituindo a projeção (pontos `provisional`).

## Dados de mercado (`src/market/`)

| O quê | Fonte | Observação |
|---|---|---|
| Fechamentos | Yahoo; brapi de reserva na B3 (`BRAPI_TOKEN` opcional) | Guardado o preço REAL do dia (o Yahoo ajusta por desdobramento; o app desfaz com os eventos em `market_splits`) |
| CDI | Banco Central, SGS 12 | Fração ao dia |
| IPCA | Banco Central, SGS 433 | O do mês M sai em M+1 |
| Câmbio | PTAX de fechamento; Yahoo para moeda que o BCB não publica | A mesma PTAX do formulário de operação |

Cada preço passado é buscado uma vez só. A série de cada ativo
(`market_series`) guarda o ticker de cada fonte: o cadastro diz a bolsa, e se
a fonte não achar, tenta as outras bolsas da mesma moeda e avisa (foi o caso
do VUAA, cadastrado como EUA mas negociado em Londres).

Desdobramento/grupamento: a quantidade do livro é multiplicada a partir da
data do evento, no histórico (`dailyValues`) e na posição de hoje
(`adjustTradesForSplits`) — não precisa lançar nada.

## Backup no Google Drive (`src/backup/`)

Opcional, ligado em "Conectar Google Drive" no menu principal. Escopo
`drive.file` (o app só vê o que criou), pedido à parte do login. O refresh
token do Drive fica cifrado em `drive_backup.refresh_token_enc`.

- **Quando:** ao entrar no app ou subir o servidor (no máximo um por dia), e
  semanalmente com o servidor rodando (`src/instrumentation.ts`), além de
  "Fazer backup agora".
- **O quê:** `octopus-AAAA-MM-DD.json.gz` com todas as linhas do usuário
  (inclusive excluídas e carimbos) e os dados de mercado que a carteira usa.
  Cache recalculável fica de fora.
- **Retenção:** 7 diários, 8 semanais, 12 mensais.
- **Restaurar:** substitui tudo do usuário numa transação, depois de guardar
  uma cópia do banco em `data/restauracoes/`.

## Usuários

A identidade é o `sub` do Google (`users.id`). O app resolve na primeira
requisição de cada sessão. MCPs e ferramentas sem sessão usam o único usuário
do banco, ou o de `OCTOPUS_USER_EMAIL` (`src/server/local-user.ts`).
