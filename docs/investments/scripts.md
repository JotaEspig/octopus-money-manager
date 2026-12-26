# Comportamento — `scripts/`

Cada arquivo é um `npm run inv:*` (`inv:install`, `inv:style`, `inv:migrate`,
`inv:reset`, `inv:verify`). São a casca fina; a lógica mora em
`src/investments/sheets/`, para que a tela Investimentos → Planilha execute
exatamente o mesmo código.

**Credencial e planilha vêm do `npm run auth:login`** (`cliContext('investments')`,
em `src/sheets/cli-auth.ts`). `INVESTMENTS_SPREADSHEET_ID` sobrepõe a planilha
escolhida no login. Como o escopo é `drive.file`, o script só enxerga planilhas
que o app criou ou que foram escolhidas no seletor dele.

## Convenções

**Não carregue o `.env.local` à mão.** `cliContext()` chama `loadEnv()`, que já
faz isso (o cliente OAuth vem de lá).

**Embrulhe em `async function main()`** e chame no fim com `.catch`. Top-level
await falha quando o arquivo é resolvido como CJS.

**Saia com código 1 em falha.** É o que permite virar passo de CI — o
`inv:verify` depende disso.

**Símbolos de status consistentes:** `✓` feito, `!` aviso, `✗` erro. Mensagem de
erro sempre acionável: quem lê precisa saber o que fazer, não só que quebrou.

## Operação destrutiva

`inv:reset` e `inv:migrate` (quando toca dados) pedem confirmação
interativa por `node:readline/promises`.

> **Não adicione `--force` a nenhum dos dois.** Uma porta dos fundos anularia o
> único mecanismo que protege anos de histórico de aportes. O reset exige
> digitar o NOME da planilha justamente porque digitar "s" é reflexo e digitar o
> nome obriga a ler a tela.

Antes de confirmar, mostre o que será perdido em números concretos — quantas
operações, quantos ativos, quantos contratos.

## Escapes ANSI

Use `\u001b[31m` e não o caractere literal. Caractere de controle no fonte é
invisível no editor e some em qualquer round-trip de ferramenta.

## Script temporário de diagnóstico

Precisou sondar a planilha? Crie o arquivo **dentro desta pasta** (o alias `@/`
e o `tsconfig` só valem aqui dentro) e apague depois. Prefixe com ponto —
`.tmp-*.ts` — para não confundir com comando de verdade.
