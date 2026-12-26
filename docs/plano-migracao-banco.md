# Plano: da planilha para um banco próprio

> **Status: concluído em 2026-12-26.** As sete fases estão feitas; o app roda
> sobre o banco (`docs/data.md` descreve o estado atual). Este documento é o
> registro da decisão. O código das planilhas, o importador
> (`npm run migrate:sheets`) e as provas de viabilidade (`scripts/poc/`) estão na
> tag git `ultima-versao-com-planilha`.
>
> **Escopo: as DUAS áreas** — finanças (Money Manager) e investimentos — saem
> da planilha juntas, para o mesmo banco.

## Resumo

Hoje as duas planilhas do Google são a fonte de verdade e os Apps Scripts fazem
o trabalho diário. A proposta:

- **Banco SQLite** (via libSQL) como fonte de verdade das duas áreas: finanças e investimentos.
- **Nada roda com o app fechado.** Ao abrir, o app recupera o que faltou:
  recorrências, cotações, CDI/IPCA e o histórico do patrimônio, recalculado a
  partir do livro de operações.
- **Backup no Google Drive** (opcional), ligado pelo botão "Conectar Google
  Drive": automático ao entrar no app e semanalmente com ele rodando, mais o
  botão "fazer agora" e restauração.
- As planilhas atuais ficam **congeladas** como arquivo (o app para de gravar
  nelas). O Apps Script e o escopo sensível `script.projects` saem.

## Por que (o que a PoC mostrou)

| Pergunta | Resultado (`scripts/poc/`) |
|---|---|
| Dá para recalcular o histórico sem a planilha? | Sim. 18 snapshots, diferença mediana de 0,17%; B3 ao centavo |
| As divergências são do método? | Não: os dois maiores picos são compras retroativas que a planilha nunca corrigiu |
| Fonte de cotações fora do Sheets? | Yahoo bate com o GOOGLEFINANCE em 11/12 ativos (o 12º tem a bolsa errada no cadastro); 22 ativos em 12 bolsas encontrados; B3 confere com o brapi |
| Custo de recuperar 3 semanas | ~16 requisições, ~1 s |

## O que ganha e o que perde

| Ganha | Perde |
|---|---|
| ~13 mil linhas a menos (integração com Sheets, Apps Scripts, verify) | Abrir o Painel no celular (volta quando o app for hospedado/Android) |
| Leitura em milissegundos, sem cache de 30 s | Editar à mão numa planilha (o backup legível é só leitura) |
| Integridade: tipos, chaves, transações | Dependência de fonte de cotação não oficial (mitigada abaixo) |
| Histórico sem buraco e com operações retroativas corretas | |
| Login só com escopos não sensíveis (some o aviso de "app não verificado") | |
| MCPs sem login do Google: só abrem o banco | |

## Tecnologia

| Decisão | Escolha | Por quê |
|---|---|---|
| Banco | **SQLite via libSQL** (`@libsql/client`), arquivo `data/octopus.db` (fora do git), modo WAL | Zero operação local; o mesmo código fala com Turso se o app for hospedado |
| Acesso | **Drizzle ORM** | Schema em TypeScript, migrações versionadas geradas, tipos nas consultas |
| Migrações | `drizzle-kit generate` + pasta `drizzle/` versionada | Substitui `SCHEMA_VERSION` + `migrations.ts` das planilhas |
| Testes | SQLite em memória por teste | Repositórios testados sem rede, como o domínio hoje |

Regras que continuam valendo:

- **Valores:** finanças em centavos inteiros (como hoje). Investimentos mantêm
  `REAL` para quantidade, preço e câmbio (o domínio já trabalha assim e
  arredonda dinheiro com `roundMoney`). Trocar isso seria refazer o domínio de
  investimentos sem ganho prático.
- **Datas** em texto ISO (`AAAA-MM-DD`) no fuso do usuário, como hoje.
- **IDs atuais preservados** (UUIDs e os numéricos vindos do `.mmbak`). Por
  isso as chaves são `(user_id, id)`: o ID `"11"` existe em contas de pessoas diferentes.
- **Exclusão lógica** (`deleted_at`) e **conflito por `updated_at`**: seguem
  valendo, porque app e MCP gravam no mesmo banco (e um app Android gravaria também).

## Tabelas e relacionamentos

Quatro grupos: **conta do usuário**, **finanças**, **investimentos** e
**dados de mercado**. Dados de mercado são públicos e **compartilhados entre
usuários** (um preço buscado serve a todos); o resto é sempre por usuário.

```mermaid
erDiagram
    users ||--o{ accounts : tem
    users ||--o{ categories : tem
    users ||--o{ transactions : tem
    users ||--o{ recurrences : tem
    users ||--o{ instruments : tem
    users ||--o{ trades : tem
    users ||--o{ allocation_targets : tem
    users ||--o{ portfolio_snapshots : "cache"
    users ||--o{ job_state : tem
    users ||--o| drive_backup : tem

    accounts ||--o{ transactions : "conta"
    accounts ||--o{ transactions : "conta destino"
    accounts |o--o{ accounts : "cartão de débito → conta"
    categories |o--o{ categories : "pai"
    categories |o--o{ transactions : classifica
    recurrences |o--o{ transactions : gerou
    accounts ||--o{ recurrences : usa
    transactions ||--o{ transaction_tags : tem
    transactions ||--o{ transaction_sources : "uids do .mmbak"

    instruments ||--o{ trades : "operações"
    instruments ||--o| fixed_income_terms : "se renda fixa"
    instruments }o--o| market_series : "cotado por"
    market_series ||--o{ market_prices : fechamentos
    portfolio_snapshots ||--o{ portfolio_snapshot_parts : "por classe/objetivo"
```

### Conta do usuário

| Tabela | Colunas principais | Observação |
|---|---|---|
| `users` | `id` (o `sub` do Google), `email`, `time_zone`, `created_at` | Resolve a pendência de fuso de `docs/auth.md` |
| `drive_backup` | `user_id` PK, `connected_at`, `folder_id`, `last_backup_at`, `last_file_id`, `last_error` | Uma linha por usuário que conectou o Drive |
| `job_state` | `user_id`, `job` (`recurrences`, `history`), `done_until`, `dirty_from`, `last_run_at`, `last_error` | O "marcador" da recuperação (ver abaixo) |
| `allocation_targets` | `user_id`, `dimension` (`class`/`objective`), `key`, `target` | Substitui as metas da aba `Config` |
| `user_settings` | `user_id`, `key`, `value` | O que sobrar de `Config` (ex.: modo privacidade) |

### Finanças

| Tabela | Colunas | Relacionamentos e regras |
|---|---|---|
| `accounts` | `user_id`, `id`, `name`, `kind`, `group_name`, `closing_day`, `due_day`, `linked_account_id`, `currency`, `sort_order`, `archived_at`, `updated_at` | `linked_account_id` → `accounts` (cartão de débito) |
| `categories` | `user_id`, `id`, `name`, `type` (`income`/`expense`), `parent_id`, `sort_order`, `archived_at`, `updated_at` | `parent_id` → `categories`; dois níveis, regra no app |
| `recurrences` | `user_id`, `id`, `kind`, `frequency`, `account_id`, `to_account_id`, `category_id`, `amount_cents`, `description`, `next_date`, `end_date`, `active`, `updated_at` | FKs para contas e categoria |
| `transactions` | `user_id`, `id`, `kind`, `date`, `account_id`, `to_account_id`, `category_id`, `amount_cents`, `description`, `excluded_from_reports`, `installment_group_id`, `installment_number`, `installment_total`, `recurrence_id`, `created_at`, `updated_at`, `deleted_at` | Índices `(user_id, date)` e `(user_id, account_id, date)`; ajuste tem valor com sinal (como hoje) |
| `transaction_tags` | `user_id`, `transaction_id`, `tag` | Substitui a coluna de texto `Tags` |
| `transaction_sources` | `user_id`, `transaction_id`, `source_uid` (único por usuário) | Mantém a reimportação do `.mmbak` idempotente |

Saldos, faturas e relatórios continuam sendo **projeções calculadas** pelo
domínio (`src/domain/`): não há tabela de saldo.

### Investimentos

| Tabela | Colunas | Relacionamentos e regras |
|---|---|---|
| `instruments` | `user_id`, `symbol`, `kind` (`listed`/`fixed_income`), `name`, `asset_class`, `currency`, `exchange`, `broker`, `objective`, `series_key`, `updated_at` | Une as abas `Ativos` e `Contratos RF`. `series_key` → `market_series` (só os listados) |
| `fixed_income_terms` | `user_id`, `symbol`, `issuer`, `indexer`, `rate`, `issue_date`, `maturity`, `daily_liquidity`, `fgc` | 1:1 com `instruments` de `kind = fixed_income`. Sem `market_value`: a marcação na curva é calculada |
| `trades` | `user_id`, `id`, `date`, `kind` (`buy`, `sell`, `dividend`, `interest`, depois `split`), `symbol`, `quantity`, `unit_price`, `currency`, `fees`, `fx_rate`, `note`, `created_at`, `updated_at`, `deleted_at` | `symbol` → `instruments`. Índice `(user_id, date)` |
| `portfolio_snapshots` | `user_id`, `date`, `total_brl`, `estimated`, `provisional` | **Cache**, um ponto por dia. Recalculável a qualquer momento |
| `portfolio_snapshot_parts` | `user_id`, `date`, `dimension` (`class`/`objective`), `key`, `value_brl` | Alimenta o rendimento por classe e por objetivo |
| `legacy_history` | `user_id`, `date`, `total_brl`, `parts` (JSON) | A aba Histórico importada, só leitura, para auditoria |

A "cotação de hoje" e o "valor bruto" da renda fixa deixam de ser gravados:
saem dos dados de mercado + domínio.

### Dados de mercado (compartilhados)

| Tabela | Colunas | Observação |
|---|---|---|
| `market_series` | `key` (ex.: `WEGE3@b3`), `provider_symbol` (ex.: `WEGE3.SA`), `currency`, `unit_scale` (1, ou 0,01 para cotação em centavos como GBp), `fetched_until`, `last_error` | Resolve o problema do VUAA: o ticker de cada fonte fica registrado |
| `market_prices` | `series_key`, `date`, `close`, `source`, `fetched_at` | Fechamento **sem ajuste**. Preço passado nunca é rebuscado |
| `fx_rates` | `currency`, `date`, `rate_brl`, `source` | USD hoje; EUR, GBP etc. quando o app aceitar outras moedas |
| `cdi_rates` | `date`, `rate_daily` | Banco Central, SGS 12 |
| `ipca_rates` | `month`, `rate_monthly`, `provisional` | Banco Central, SGS 433; `provisional` enquanto é projeção |

## Recuperação ao abrir ("recalcular o passado")

Cada usuário tem em `job_state` o dia até onde está em dia (`done_until`) e,
quando algo retroativo acontece, a data a partir da qual refazer (`dirty_from`).

**Quando roda:** ao abrir o app (primeira requisição do dia), depois de gravar
uma operação com data no passado e quando um dado de mercado é revisado (IPCA
publicado substituindo a projeção).

**O que faz, em ordem:**

1. **Recorrências:** gera as ocorrências até hoje (IDs `<regra>_<data>_1`, como o Apps Script faz hoje).
2. **Mercado:** busca só o que falta: CDI, IPCA, câmbio e fechamentos dos ativos com posição no intervalo.
3. **Histórico:** recalcula um ponto por dia de `min(dirty_from, done_until)` até hoje e substitui os pontos antigos desse intervalo.
4. **Marca** `done_until = hoje` e limpa `dirty_from`.

Rodar duas vezes dá o mesmo resultado. Se falhar no meio, o marcador não anda e a
próxima vez termina o serviço. A tela mostra "atualizando…" enquanto isso.

**Casos de borda:**

| Caso | Tratamento |
|---|---|
| Fonte de preço fora do ar | Usa o último preço conhecido, marca o ponto `estimated`, refaz quando o preço chegar |
| IPCA ainda não divulgado | Projeção (último IPCA, como hoje), mês `provisional`, refeito ao publicar |
| Desdobramento/grupamento | Novo tipo de operação `split` (razão) — antes disso, aviso ao detectar salto de preço |
| Ativo fora de bolsa | O cache já tem o passado; depois, vale o último preço até venda/baixa |

**Fontes:** Yahoo (principal), brapi (reserva para B3, com token gratuito do
usuário em `.env.local`), Banco Central (CDI, IPCA, PTAX). Um módulo por fonte,
com testes sobre respostas gravadas (sem rede no `npm test`).

Descoberto na fase 2: o Yahoo devolve o fechamento **já ajustado por
desdobramento** (NVDA antes do 10:1 aparece dividido por 10). O app pede os
eventos junto (`events=split`), guarda em `market_splits` e grava o preço REAL
do dia. Câmbio: PTAX de fechamento (Yahoo para moeda que o BCB não publica).
Medido com a carteira real: 1ª sincronização 16 requisições/3,7 s; no mesmo
dia, 2 requisições/0,2 s.

## Google Drive: conectar e backup

### Conectar

- O **login com Google continua obrigatório** (é a identidade do usuário) e passa a pedir só `openid email`.
- **"Conectar Google Drive" é opcional.** Sem ele o app funciona igual, só
  sem backup na nuvem. O botão (no menu principal e nas configurações) pede
  `drive.file` por **autorização incremental** (`include_granted_scopes`).
  Continua não sensível: o app só enxerga o que ele mesmo criar.
- Ao conectar, cria a pasta **"Octopus — Backups"**, faz o primeiro backup e
  grava a linha em `drive_backup`.
- **Desconectar** para os backups (os arquivos continuam no Drive).

### Quando faz backup

- **Ao entrar no app ou subir o servidor**: roda em segundo plano depois da
  recuperação, sem travar a tela. No máximo **um por dia**, para não encher o
  Drive quando o app é aberto várias vezes.
- **Semanalmente**, enquanto o servidor estiver rodando (temporizador interno).
- **"Fazer backup agora"**, a qualquer momento.
- Com o app fechado não há agendamento: sem acesso não há dado novo.
- Falha (sem internet, acesso revogado) vira aviso discreto e tenta no próximo acesso.

### O que vai no backup

| Arquivo | Para quê |
|---|---|
| `octopus-AAAA-MM-DD.json.gz` | **Restaurável.** Todas as tabelas do usuário (finanças e investimentos) + os fechamentos de mercado dos ativos dele (garante o histórico mesmo se o Yahoo sumir). Formato versionado, validado por zod, que evolui o formato JSON de troca que já existe |

Sem XLSX legível (decidido).

**Retenção:** os últimos 7 diários, 8 semanais e 1 por mês nos últimos 12
meses (o app apaga os mais antigos que ele mesmo criou).

### Restaurar

"Restaurar de um backup" lista os arquivos da pasta, valida, mostra o resumo
(quantas contas, operações, período) e pede confirmação. Antes de substituir,
guarda uma cópia local do banco atual.

## Migração das planilhas (uma vez)

1. **Importador** (`npm run migrate:sheets -- --dry-run`) lê as duas planilhas
   com o código atual (`readAll`, `readPortfolioData`, CDI, IPCA, Histórico) e grava no banco.
2. **Relatório de conferência** (bloqueante): saldo por conta, total de
   lançamentos, posição e preço médio por ativo, valor da carteira hoje, metas.
   Tudo tem que bater **exatamente**; o histórico recalculado é comparado com a
   aba Histórico (como na PoC) e a aba vai inteira para `legacy_history`.
3. **Troca:** o app passa a ler e gravar no banco. As planilhas ficam congeladas
   (sem apagar nada) e você desativa os gatilhos do Apps Script pelo menu.
4. **Volta atrás:** enquanto a fase 6 não acontece, dá para voltar à planilha
   (o importador nunca escreve nela).

## Fases

| Fase | Entrega | Estimativa |
|---|---|---|
| 1. Banco ✅ | Schema Drizzle, migrações, repositórios de finanças e investimentos, testes em memória | 4–5 dias |
| 2. Mercado ✅ | Módulos Yahoo/brapi/BCB, `market_series`, cache, testes com respostas gravadas | 2–3 dias |
| 3. Recuperação ✅ | `job_state`, recorrências, valorização diária (`valueAt` no domínio), `dirty_from` em gravações retroativas | 3–4 dias |
| 4. Importação ✅ | Importador + relatório de conferência, com dry-run | 2–3 dias |
| 5. Troca ✅ | Rotas, Visão geral, Estatísticas e os dois MCPs lendo do banco; telas de configuração de planilha saem | 3–4 dias |
| 6. Drive ✅ | Conectar (escopo incremental), backup automático/manual, retenção, restauração | 2–3 dias |
| 7. Limpeza ✅ | Remove `src/sheets`, `src/investments/sheets`, `apps-script/`, scripts `verify`/`inv:*`, Picker e `script.projects`; atualiza docs | 2 dias |

**Total: 3 a 4 semanas** de trabalho focado. As fases 1–4 não mudam nada para
você (a planilha segue valendo); a troca acontece só na 5, depois do relatório
de conferência bater.

## Riscos

| Risco | Mitigação |
|---|---|
| Yahoo muda ou bloqueia a API | brapi de reserva na B3; cache torna cada preço uma busca única; o backup carrega os preços |
| Perda do disco local | Backup no Drive ao entrar e semanal + cópia antes de restaurar. Sem Drive conectado, o app avisa que não há backup na nuvem |
| Desdobramento distorce o histórico | Operação `split`; alerta ao detectar salto de preço sem operação |
| Perder o acesso pelo celular | Aceito até a hospedagem; libSQL permite migrar para Turso sem trocar o código |
| Divergência na importação | Relatório de conferência bloqueante; planilhas intactas para voltar atrás |

## Decisões (aprovadas em 2026-12-26)

1. **SQLite (libSQL) + Drizzle** como banco e acesso.
2. **Planilhas congeladas** como arquivo, sem espelho automático depois da migração.
3. **Sem XLSX**: o backup é só o JSON restaurável.
4. **Backup ao entrar no app/subir o servidor (no máximo um por dia) e semanal**
   com ele rodando, mais o botão manual. Retenção: 7 diários, 8 semanais, 12 mensais.
5. **Login com Google obrigatório** (`openid email`); **Drive opcional**, conectado
   à parte por autorização incremental.
6. **Histórico diário** (com visão semanal/mensal nos gráficos) e a aba Histórico
   preservada como `legacy_history`.
7. **Ordem das fases** como na tabela acima.
