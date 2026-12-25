@AGENTS.md

# Octopus Money Manager — mapa do projeto

Gerenciador de finanças pessoais no estilo do Money Manager (Realbyte), com o
**Google Sheets como fonte de verdade** editável tanto pelo app quanto à mão.
Mesma arquitetura do `octopus-investments-manager`.

| Pasta | Papel |
|---|---|
| `src/domain/` | Regras financeiras — autoridade sobre os números |
| `src/import/` | Leitores de fontes externas (backup `.mmbak`) |
| `src/exchange/` | Formato de troca JSON: contrato público, validação, exportar/importar |
| `src/sheets/` | Contrato das abas (`schema.ts`) e codec linha ↔ domínio (`codec.ts`) |
| `src/server/` | Regras de escrita (`plan.ts`, puro) e execução (`commands.ts`, `store.ts` com cache) |
| `src/app/` | Telas e rotas de API do app |
| `src/components/` | Componentes (formulário, gráficos, provedor de dados) |
| `src/lib/` | Dinheiro (centavos), datas, schemas de entrada, erros |
| `apps-script/` | Roda dentro da planilha: ID/carimbo das linhas digitadas, recorrências |
| `scripts/` | `npm run import:check` etc. |
| `mcp/` | Servidor MCP: o agente consulta, verifica e lança (`docs/mcp.md`) |
| `docs/` | Regras de negócio, por assunto |

`src/sheets/` também tem `client.ts` (API + retry), `bootstrap.ts` (instalador),
`repositories.ts` (leitura/gravação por ID), `import.ts` e `migrations.ts`.
As abas de APRESENTAÇÃO (Painel, Fluxo mensal, Por categoria, Saldos, Faturas)
são `views.ts` (layout + fórmulas), `views-install.ts` e `views-verify.ts`.

Ideias adiadas (orçamento etc.): `docs/ideas.md`.

| Arquivo | Assunto |
|---|---|
| `docs/domain.md` | Saldos, cartão e fatura, parcelas, transferências |
| `docs/import.md` | Formato do `.mmbak` e como conferir |
| `docs/sheets.md` | Contrato da planilha, armadilhas do Sheets, edição manual |
| `docs/app.md` | O app: decisões, fluxo de dados, regras de escrita, conflito, telas, como ver o visual |
| `docs/ideas.md` | Ideias discutidas e deliberadamente NÃO implementadas (orçamento) |
| `docs/apps-script.md` | O que o script faz, instalação, duplicação com `schema.ts` |
| `docs/mcp.md` | Servidor MCP: ferramentas, regras de escrita, instalação |
| `docs/exchange.md` | Formato JSON de exportação/importação e suas regras |
| `docs/auth.md` | Login com Google, sessão, escopos, Picker, configuração no Google Cloud |

## Princípios herdados do Octopus

- A planilha guarda histórico que **não pode ser recriada**: mudança de schema
  exige `SCHEMA_VERSION` + migração; nunca sugira reset para resolver versão.
- Abas de DADOS (o código escreve) ≠ abas de APRESENTAÇÃO (fórmula, reconstruídas).
- Ledger é append-mostly; saldo, fatura e posição são **projeções**.

## O que muda por a planilha também ser editada à mão

1. Identidade por **ID**, nunca por número de linha (o usuário ordena e insere).
2. Apps Script `onEdit` preenche `id` e `atualizado_em` de linha nova.
3. Concorrência otimista por `atualizado_em` antes de gravar.
4. Exclusão lógica, para app e planilha não discordarem sobre linha apagada.

## Convenção de commit

`tipo(escopo opcional): mensagem` — tipos `feat`, `fix`, `refactor`, `docs`,
`test`, `chore`; mensagem em português, minúscula, sem ponto final.

## Testes

`npm test` (domínio, importador, codec e regras de escrita, sem rede) e `npm run typecheck`.
`npm run dev` sobe o app em 127.0.0.1:3000; `npm run ui:snapshot` tira screenshots dele.
O que fala com o Google Sheets é verificado por `npm run verify:sheet`.
Acesso: login com Google (OAuth, `drive.file` + `script.projects`), ver `docs/auth.md`.
Configuração do cliente OAuth em `.env.local`; token dos scripts em `secrets/` (ambos fora do git).
