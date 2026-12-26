@AGENTS.md

# Octopus — mapa do projeto

Finanças pessoais (estilo Money Manager, da Realbyte) **e** carteira de
investimentos num app só, com o **Google Sheets como fonte de verdade**. São
duas planilhas no Drive da pessoa — uma por módulo — e uma interface com menu
principal: **Visão geral** (só leitura, as duas), **Finanças** e
**Investimentos**. O repositório `octopus-investments-manager` foi absorvido
aqui e está arquivado.

| Pasta | Papel |
|---|---|
| `src/domain/` | Regras financeiras de FINANÇAS — autoridade sobre os números |
| `src/db/` | **Em construção** (plano de migração): banco SQLite/Drizzle das duas áreas; migrações em `drizzle/` |
| `src/market/` | **Em construção**: cotações (Yahoo, brapi), CDI/IPCA/PTAX (Banco Central) e a sincronização incremental |
| `src/backup/` | Backup opcional no Google Drive (formato, retenção, conectar, restaurar) |
| `src/investments/` | Módulo de INVESTIMENTOS inteiro: `domain/`, `sheets/`, `lib/`, `components/` (cada um com `CLAUDE.md`) |
| `src/overview/` | Visão geral: soma as duas autoridades, sem recalcular (`docs/overview.md`) |
| `src/import/` | Leitores de fontes externas (backup `.mmbak`) |
| `src/exchange/` | Formato de troca JSON: contrato público, validação, exportar/importar |
| `src/sheets/` | Planilha de finanças: contrato (`schema.ts`), codec; e a infra COMPARTILHADA: `auth.ts`, `client.ts`, `cli-auth.ts`, `script-install.ts` |
| `src/server/` | Sessão, `request.ts` (contexto por módulo), regras de escrita (`plan.ts`) e execução (`commands.ts`, `store.ts`) |
| `src/app/` | `/` menu principal, `visao-geral/`, `financas/`, `investimentos/`, rotas de API (`api/investimentos/` é do módulo) |
| `src/components/` | Componentes de finanças + compartilhados (`connect-screens.tsx`, `side-shell.tsx`, `charts.tsx`) |
| `src/lib/` | Dinheiro (centavos), datas, schemas de entrada, erros, `modules.ts` |
| `apps-script/` | `Code.gs` (finanças) e `investments/Code.gs` — instalados pelo app via API |
| `scripts/` | `npm run import:check` etc.; `scripts/investments/` são os `inv:*` |
| `mcp/` | `server.ts` (finanças, lê e grava) e `investments.ts` (carteira, só leitura) |
| `.claude/` | Agente `consultor-investimentos` e skills (fonte; `./install.sh` instala) |
| `docs/` | Regras de negócio, por assunto; `docs/investments/` para o módulo |

`src/sheets/` também tem `bootstrap.ts` (instalador), `repositories.ts`
(leitura/gravação por ID), `import.ts`, `migrations.ts` e `connect.ts`.
As abas de APRESENTAÇÃO de finanças (Painel, Fluxo mensal, Por categoria,
Saldos, Faturas) são `views.ts` (layout + fórmulas), `views-install.ts` e
`views-verify.ts`.

Ideias adiadas (orçamento etc.): `docs/ideas.md`.

| Arquivo | Assunto |
|---|---|
| `docs/app.md` | Menu principal e áreas; o app de finanças: decisões, fluxo de dados, escrita, conflito, telas, como ver o visual |
| `docs/overview.md` | Visão geral: o que soma, de onde vem cada número, meses sem dado |
| `docs/auth.md` | Login com Google, sessão (uma planilha por módulo), escopos, Picker, CLI |
| `docs/domain.md` | Finanças: saldos, cartão e fatura, parcelas, transferências |
| `docs/import.md` | Formato do `.mmbak` e como conferir |
| `docs/sheets.md` | Contrato da planilha de finanças, armadilhas do Sheets, edição manual |
| `docs/ideas.md` | Ideias discutidas e deliberadamente NÃO implementadas (orçamento) |
| `docs/plano-migracao-banco.md` | **Em andamento**: planilhas → banco SQLite próprio, recuperação ao abrir, backup no Drive |
| `docs/apps-script.md` | O script de finanças, instalação, duplicação com `schema.ts` |
| `docs/mcp.md` | Servidores MCP: ferramentas, regras de escrita, instalação |
| `docs/exchange.md` | Formato JSON de exportação/importação e suas regras |
| `docs/investments/*.md` | Investimentos: `domain` (preço médio, renda fixa, IR, XIRR), `sheets` (dialeto de fórmula), `apps-script`, `app`, `lib`, `scripts`, `mcp` |

## Princípios (valem para os dois módulos)

- A planilha guarda histórico que **não pode ser recriada**: mudança de schema
  exige `SCHEMA_VERSION` + migração; nunca sugira reset para resolver versão.
- Abas de DADOS (o código escreve) ≠ abas de APRESENTAÇÃO (fórmula, reconstruídas).
- Ledger é append-mostly; saldo, fatura e posição são **projeções**.

## Finanças: o que muda por a planilha também ser editada à mão

1. Identidade por **ID**, nunca por número de linha (o usuário ordena e insere).
2. Apps Script `onEdit` preenche `id` e `atualizado_em` de linha nova.
3. Concorrência otimista por `atualizado_em` antes de gravar.
4. Exclusão lógica, para app e planilha não discordarem sobre linha apagada.

## Convenção de commit

`tipo(escopo opcional): mensagem` — tipos `feat`, `fix`, `refactor`, `docs`,
`test`, `chore`; mensagem em português, minúscula, sem ponto final.

## Investimentos: mudanças no schema da planilha

Regra de funcionamento do versionamento, vale sempre. A planilha de
investimentos guarda anos de histórico de aportes e **não pode ser recriada**.
`npm run inv:reset` existe para recomeçar por vontade própria — nunca como
solução para diferença de versão.

Antes de mexer em `src/investments/sheets/schema.ts`, pergunte: **isto muda a
posição ou o significado de uma coluna nas abas de DADOS?** (`Operações`,
`Ativos`, `Contratos RF`, `Cotações`, `CDI`, `Histórico`, `Config`)

| Resposta | O que fazer |
|---|---|
| Não — só aba de apresentação, Painel ou fórmula | Nada. O instalador reconstrói essas abas inteiras. |
| Sim, mas é coluna nova **no fim** | Suba `SCHEMA_VERSION`, registre a migração com `touchesData: false`. |
| Sim: renomear, remover, reordenar, inserir no meio, mudar formato | Suba `SCHEMA_VERSION` **e** registre migração com `touchesData: true`. |

Toda versão ganha entrada em `src/investments/sheets/migrations.ts`, inclusive
as aditivas; cada migração transforma só da versão imediatamente anterior;
nunca pule número. Use as primitivas existentes (`insertColumn`,
`deleteColumn`, `moveColumn`, `renameSheet`, `transformColumn`).

Três defesas já existem — não as contorne: teste falha se `SCHEMA_VERSION`
subir sem migração; `inv:install` recusa com migração pendente que toca dados;
`inv:install` recusa cabeçalho divergente nas abas de dados
(`checkDataSheetDrift`). Se travar, registre a migração — não afrouxe a trava.

Depois de mexer: `npm test`, `npm run inv:migrate`, `npm run inv:install`,
`npm run inv:verify`. O `inv:verify` guarda a duplicação consciente entre as
fórmulas da planilha e `src/investments/domain/`; `apps-script/investments/Code.gs`
reimplementa a marcação na curva de `fixed-income.ts` — mexeu num, mexa no outro.

`Config` dos investimentos tem linhas FIXAS (`CONFIG_FX_ROW`,
`CONFIG_PRIVACY_ROW`): chave nova só no FIM de `CONFIG_ROWS`.

### Pedidos comuns em investimentos

| Pedido | Pastas que mudam (todas sob `src/investments/` salvo indicação) |
|---|---|
| Novo tipo de ativo | `domain/types.ts` → `lib/schemas.ts` → `sheets/schema.ts` + `styling.ts` → `apps-script/investments/Code.gs` → `mcp/investments.ts` |
| Nova coluna numa aba de DADOS | `sheets/schema.ts` + `sheets/migrations.ts` — regra acima |
| Novo indicador ou gráfico no Painel | `sheets/bootstrap.ts` + `sheets/styling.ts` |
| Nova regra de cálculo | `domain/` → espelhar em `sheets/` e, se renda fixa, em `apps-script/investments/Code.gs` |
| Novo campo no formulário de operação | `lib/schemas.ts` → `components/trade-form.tsx` → `src/app/api/investimentos/trades/` → `sheets/repositories.ts` |

## Testes

`npm test` (domínio, importador, codec, regras de escrita, visão geral e o
domínio de investimentos, sem rede) e `npm run typecheck`.
`npm run dev` sobe o app em 127.0.0.1:3000; `npm run ui:snapshot` tira screenshots dele.
O que fala com o Google Sheets é verificado por `npm run verify:sheet` (finanças)
e `npm run inv:verify` (investimentos).
Acesso: login com Google (OAuth, `drive.file` + `script.projects`), ver `docs/auth.md`.
Scripts e MCPs: `npm run auth:login -- --financas <ID> --investimentos <ID>`.
Configuração do cliente OAuth em `.env.local`; token dos scripts em `secrets/` (ambos fora do git).
