# Comportamento — `apps-script/`

Este código **não faz parte do build**. Ele roda no runtime do Google, dentro da
planilha, por um gatilho diário. É o que mantém a planilha viva com a interface
desligada — que é o estado normal, já que ela só roda na máquina do usuário.

## Duplicação deliberada

`Code.gs` reimplementa a marcação na curva de `src/investments/domain/fixed-income.ts`.
**Não dá para importar TypeScript aqui** — é o preço de a planilha precificar
renda fixa sozinha.

> **Mexeu num, mexa no outro.** As fórmulas precisam continuar espelhadas:
> pós-fixado aplica o percentual sobre a TAXA diária, prefixado e IPCA+ usam
> base 252, o dia da aplicação não rende, e o fator de IPCA de
> `src/investments/domain/inflation.ts` tem espelho em `inflationFactor` (`Code.gs`) —
> inclusive `weekdaysBetween` e a regra do dia 15.

## A ordem de `dailyUpdate()` importa

```
refreshQuotes → fetchCdi → fetchIpca → repriceFixedIncome → formatMixedCurrency → snapshotWeekly → recordLastRun
```

**`refreshQuotes` vem primeiro** porque o snapshot depende das cotações. O
`GOOGLEFINANCE` só recalcula com a planilha ABERTA, e o gatilho roda com ela
fechada — sem forçar, o histórico seria construído sobre preço congelado do
último dia em que alguém abriu, e sem nenhum sinal disso. Forçar é apagar a
fórmula e reescrevê-la; não existe API de "recalcule agora".

Isso abre uma janela de milissegundos com a coluna vazia. Por isso as fórmulas
são lidas para a memória ANTES, a restauração está em `finally`, e existe
`repairQuotes()` no menu para reconstruí-las a partir de `Ativos`. Ao mexer
nessa função, **preserve as três proteções**.

**`recordLastRun` vem por último**, e só se tudo passou: carimbo gravado após
falha diria que está tudo bem quando não está. É ele que faz a tela Planilha conseguir
dizer "não roda há 12 dias" — sem isso, gatilho quebrado é invisível.

## A única aba de apresentação que o Apps Script toca

`formatMixedCurrency()` aplica `US$`/`R$` célula a célula na aba "Ações Exterior", conforme
a moeda de cada linha. É exceção à regra geral do projeto ("abas de
apresentação são só do TypeScript/`schema.ts`, reconstruídas pelo
`inv:install`"): o formato numérico de uma célula não pode depender do VALOR
de outra no Google Sheets, e a moeda de cada linha só se sabe depois que o
`FILTER`/`SORT` de `Ativos` calcula — código estático não tem como formatar por
linha. Como a ordem das linhas é dinâmica (ativo novo desloca todo mundo), a
formatação precisa ser refeita sempre que a lista muda — daí rodar dentro do
`dailyUpdate` (uma vez por dia é suficiente) e ter item de menu próprio para
quando não dá pra esperar.

`MIXED_SHEET_TITLE`/`MIXED_VIEW_FIRST_ROW`/`MIXED_NATIVE_FIRST_COL`/`MIXED_CURRENCY_COL`
duplicam `VIEW_SHEET.intl_stock`/`VIEW_FIRST_ROW`/o layout de `marketColumns` em
`src/investments/sheets/schema.ts`. Mudou a ordem das colunas da aba Ações Exterior lá, mude aqui.

`tickerFor()` espelha `googleFinanceTicker()` de `src/investments/sheets/repositories.ts`:
o prefixo do GOOGLEFINANCE vem da coluna "Bolsa" de `Ativos` (`b3` → `BVMF:`,
`lse` → `LON:`, `us` → sem prefixo), com a moeda como recurso quando a bolsa
está vazia. Usado por `repairQuotes` e pelo backfill.

## Restrições do ambiente

- Sem `import`/`export` e sem npm. Só as globais do Apps Script
  (`SpreadsheetApp`, `UrlFetchApp`, `Utilities`, `ScriptApp`).
- Os nomes de aba em `SHEETS` e os intervalos em `CLASS_TOTAL_RANGES` precisam
  bater **exatamente** com `src/investments/sheets/schema.ts`. Renomeou lá, renomeie aqui.
- `DASHBOARD_PRIVACY_COL` é a coluna do checkbox de privacidade no Painel,
  duplicada de `DASHBOARD.privacyCheckboxColumn`. Mexeu no layout do Painel e
  ela andou? O `onEdit` só volta a espelhar o clique para `Config` depois que o
  `Code.gs` novo chegar à planilha — botão "Instalar script" da tela Planilha
  ou `npm run inv:install`, que reenviam quando o hash do arquivo muda.
- `SpreadsheetApp.flush()` antes de ler valor de fórmula, senão o snapshot lê o
  estado anterior.
- Toda escrita de linha nova passa por `ensureRows` antes: `getRange` além da
  grade lança erro, e a aba CDI (~252 linhas por ano) encheria as 1000 linhas
  padrão em uns quatro anos, derrubando o `dailyUpdate` inteiro.

## Como chega à planilha

O app instala o script pela Apps Script API com a credencial do próprio usuário
(login com Google, escopo `script.projects`) — o mesmo mecanismo de finanças,
`src/sheets/script-install.ts`, com o alvo `INVESTMENTS_SCRIPT`
(`src/investments/sheets/script.ts`). `script_id` e `script_hash` ficam em
`Config`, achados pelo nome e sempre depois das chaves de `CONFIG_ROWS` (o
script só é instalado depois do instalador, então `CONFIG_FX_ROW` e
`CONFIG_PRIVACY_ROW` não se movem).

O que continua manual: o gatilho diário. A API do Apps Script não cria gatilhos
de tempo — só código rodando dentro do próprio script cria. A pessoa clica uma
vez em **Carteira → Ativar atualização diária**.

**Planilha com script colado à mão** (de antes do login com Google): `Config`
tem `apps_script_last_run` mas não `script_id`. A API não lista scripts
vinculados, então o app NÃO instala outro por cima — ficariam dois menus e,
com os dois gatilhos, duas atualizações por dia. A tela Planilha avisa para
desativar o gatilho, apagar o projeto antigo e então instalar pelo app
(`hasManualScript`, em `src/investments/sheets/connect.ts`).

## Limitações declaradas — repasse, não esconda

- **IPCA+ é aproximado**: o fator de inflação segue a convenção do VNA do
  Tesouro (IPCA do mês m incorporado por inteiro no dia 15 do mês seguinte,
  pro-rata por dias úteis entre dois dias 15), mas com duas simplificações —
  dias úteis são dias de semana (sem feriados) e o mês ainda não divulgado usa o
  último IPCA realizado, porque a projeção da ANBIMA não é API aberta. Não
  fecha com o extrato ao centavo. Se a aba `IPCA` estiver vazia, o papel volta a
  render só o cupom real (subestimado).
- **Resgate parcial** é subtraído pelo valor de face, o que subestima o saldo.
  Aplicar e resgatar no vencimento — o caso normal — é exato.

## Testar

Não há teste automatizado aqui. A verificação é manual, pelo editor do Apps
Script: rodar `fetchCdi()` e conferir contra o site do BCB, e rodar
`snapshotWeekly()` duas vezes para confirmar que não duplica a linha da semana.

## O histórico é a única coisa irreversível

CDI e renda fixa se recuperam sozinhos — são recalculados da série inteira a
cada execução. O patrimônio de um mês passado, não: ninguém guarda "quanto
valia a carteira em julho".

Três camadas cuidam disso, e mexer numa exige entender o papel dela:

1. **`onOpenSafetyNet`** — gatilho instalável de abertura. Só age se o mês
   corrente não tem linha, porque abrir a planilha não pode custar meio minuto
   de recálculo. É a rede que pega o caso comum (gatilho diário quebrado, mas
   você abriu a planilha para olhar a carteira).
2. **`missingHistoryMonths`** em `src/investments/domain/history.ts` — descobre o buraco e
   a tela Planilha reporta. Ignora o mês CORRENTE de propósito: ele é do snapshot
   diário, e tratá-lo como buraco faria reclamar todo dia 1º.
3. **`backfillHistory`** — reconstrói. Posição vem do livro-razão, preço vem do
   `GOOGLEFINANCE` com data histórica (validado: funciona para ação americana,
   ticker `BVMF:` e câmbio, inclusive anos atrás), renda fixa vem da marcação
   na curva.

`CLASS_ORDER` espelha `ASSET_CLASSES` de `src/investments/domain/types.ts`. Trocar a ordem
lá sem trocar aqui embaralha as colunas do histórico em silêncio.

O backfill usa uma aba de rascunho temporária (`__backfill__`), criada e
apagada em `finally`. É de propósito: fórmula histórica precisa de espaço e não
pode esbarrar em dado de verdade num canto da `Config`.

## Histórico por objetivo

`snapshotWeekly` grava também uma coluna por objetivo, lida dos intervalos
nomeados `TOTAL_GOAL_<OBJETIVO>`. `OBJECTIVE_ORDER` em `Code.gs` espelha
`OBJECTIVES` de `src/investments/domain/types.ts` — mesma regra do `CLASS_ORDER`: ordem
trocada de um lado só embaralha o histórico em silêncio.
`backfillObjectives` preenche só as células de objetivo vazias das linhas
antigas; nunca reescreve total nem classes.

## Histórico por classe (v9)

A v9 trocou "Ações EUA" + "ETFs" por "Ações BR" + "Ações Exterior". A coluna
"ETFs" misturava ETF da B3 com ETF americano, então não havia como dividir o
valor gravado: a migração apaga as duas colunas novas nas linhas antigas.
`backfillClasses` (menu `Reconstruir histórico por classe`) as reconstrói pelo
mesmo caminho de `backfillObjectives` — livro-razão, cotação histórica e a
classe cadastrada hoje — e só escreve célula de classe vazia, então FIIs e Renda
Fixa gravados continuam como estavam.
