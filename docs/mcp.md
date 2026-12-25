# Servidor MCP (`mcp/server.ts`)

Dá a um agente (Claude Code, Claude Desktop…) acesso à planilha por ferramentas
tipadas: consultar, verificar e **gravar**.

## Diferença consciente do Octopus Investments

O MCP do Investments é somente leitura: lá, um lançamento errado contamina preço
médio e imposto em silêncio. Aqui a escrita é permitida porque o erro é
**visível e reversível**: o lançamento aparece no app e na planilha, a exclusão é
lógica, e não há cálculo derivado escondido que dependa dele por meses.

As salvaguardas que tornam isso aceitável:

1. **Mesmas regras do app.** As ferramentas de escrita chamam `src/server/commands.ts`
   e validam com os schemas de `src/lib/schemas.ts`: o agente não grava nada que
   o formulário recusaria (conta arquivada, categoria de outro tipo, parcela em
   receita…).
2. **Conflito.** Editar e excluir exigem `expectedUpdatedAt` (lido na consulta).
   Se a linha mudou na planilha depois, a gravação é recusada.
3. **Exclusão lógica.** `money_delete_transaction` só marca a linha.
4. **Aprovação do cliente.** O Claude Code pede permissão a cada chamada de
   ferramenta de escrita (a não ser que você libere).
5. **Descrições pedem confirmação** quando há ambiguidade, e tratam duplicado
   como suspeita, não como certeza.

## Ferramentas

| Ferramenta | Faz |
|---|---|
| `money_overview` | Saldos de hoje, patrimônio, mês corrente, situação dos cartões |
| `money_catalog` | Contas, categorias (dois níveis) e recorrências, com IDs |
| `money_transactions` | Busca com filtros (padrão: mês corrente); traz `updatedAt` |
| `money_report` | `AAAA-MM`: mês e categorias. `AAAA`: os 12 meses |
| `money_card` | Faturas de um cartão (FIFO de pagamentos) |
| `money_check` | Linhas ilegíveis, recorrência atrasada, cartão vencendo, sem categoria, duplicados, arquivada com saldo |
| `money_create_transaction` | Lançamento, parcelado ou recorrente |
| `money_update_transaction` | Edição parcial de UM lançamento |
| `money_delete_transaction` | Exclusão lógica |
| `money_pay_card` | Pagamento de fatura |
| `money_update_recurrence` | Valor, datas, ativa/inativa |
| `money_save_account` / `money_save_category` | Criar ou editar (parcial) |

As consultas são funções puras em `src/server/queries.ts` (testadas sem rede).
O servidor só registra as ferramentas e trata erro.

**Unidade:** o MCP fala em **reais** (12.5 = R$ 12,50) na leitura e na escrita,
porque é o que os schemas de escrita recebem. O domínio continua em centavos.

**Edição parcial:** o servidor lê o registro atual, aplica só os campos
informados e valida o resultado inteiro com o schema do app.

## Arquitetura

- **Não passa pela API HTTP**: funciona com o `next dev` desligado.
- **Credencial**: a dos scripts (`npm run auth:login -- <ID>`, em
  `secrets/oauth-token.json`). `MONEY_SPREADSHEET_ID` no `.env.local` sobrepõe.
- O processo faz `chdir` para a raiz do projeto: o Claude Code o lança de
  qualquer diretório.
- Cache de 30 s por processo (o mesmo `store.ts` do app). Escritas sempre leem
  a planilha de novo; `money_check` também. Edição feita no app ou na planilha
  aparece aqui em até 30 s nas consultas comuns.
- Erro vira `isError: true` com mensagem acionável (sem login → `auth:login`;
  conflito → reler). Nunca "sem dados" quando o problema é acesso.

## Instalar no Claude Code

```bash
npm run auth:login -- --financas <ID> --investimentos <ID>     # uma vez
claude mcp add -s user money-manager -- \
  "$PWD/node_modules/.bin/tsx" --tsconfig "$PWD/tsconfig.json" "$PWD/mcp/server.ts"
./install.sh     # o MCP da carteira (`carteira`), o agente e as skills de investimento
```

O servidor da carteira é `mcp/investments.ts` (`npm run mcp:investments`),
somente leitura — ver `docs/investments/mcp.md`.

## Testar sem cliente MCP

```bash
printf '%s\n' \
 '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"t","version":"1"}}}' \
 '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
 '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"money_overview","arguments":{}}}' \
 | npm run --silent mcp
```

## Ao mexer

- Ferramenta nova de escrita: passe por `commands.ts` e por um schema de
  `src/lib/schemas.ts`. Nunca grave linha direto daqui.
- A descrição é parte do produto: diga a unidade, o que o número significa e
  quando pedir confirmação.
- Campo novo no domínio: confira se `queries.ts` precisa expô-lo.
