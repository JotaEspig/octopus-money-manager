# O app (`src/app/`, `src/components/`, `src/server/`)

## Estrutura: menu principal e três áreas

O app une dois módulos, cada um com a **sua** planilha no Drive da pessoa:

| Área | Rota | Planilha | Doc |
|---|---|---|---|
| Visão geral | `/visao-geral` | lê as duas, só leitura | `docs/overview.md` |
| Finanças | `/financas/*` | Money Manager | este arquivo |
| Investimentos | `/investimentos/*` | Carteira | `docs/investments/app.md` |

- `/` é o **menu principal** (`src/app/page.tsx`): sem login mostra o login;
  logo depois do login, se falta alguma planilha, mostra a **configuração das
  duas** (criar ou escolher no Picker, uma por módulo). Dá para continuar com
  uma só ("configurar depois" vale até fechar a aba); a área sem planilha pede
  a dela quando abrir.
- Dentro de cada área, o topo do menu lateral (`AreaHeader`, em
  `src/components/side-shell.tsx`) tem **Menu principal** (voltar) e o nome da
  área — é como se sabe onde se está.
- Sessão: `spreadsheets: { finance?, investments? }` (`src/lib/modules.ts`).
  `/api/spreadsheet` recebe `module`; `withSheets` é finanças e
  `investmentsSheets()` é investimentos (`src/server/request.ts`). Sem planilha
  do módulo → 409 com `needs: 'spreadsheet'` e `module`.
- As rotas antigas de finanças (`/stats`, `/accounts`, `/categories`, `/more`)
  redirecionam para `/financas/...` (`next.config.ts`).

## Finanças

Interface no estilo do Money Manager (Realbyte), **feita para uso no computador**,
que lê e grava na planilha. A planilha continua sendo a fonte de verdade: o que se edita
lá aparece no app ao atualizar, e o que se grava no app vai para a planilha.

## Decisões

- **Desktop primeiro.** Barra lateral fixa, tabelas e painéis lado a lado
  (a primeira versão era uma tela de celular; foi refeita porque o uso é no
  computador). Não há layout para celular.
- **O app TEM gráficos** (diferente do Octopus Investments, que deixa o painel
  só na planilha). É um app de finanças pessoais: os gráficos são o produto. O custo é calcular em dois lugares (fórmulas da planilha e
  `src/domain/reports.ts`); `npm run verify:sheet` compara os dois.
- **Login com Google, planilha escolhida pela pessoa.** Não há service account
  nem `.env` por usuário: quem usa entra com Google e cria ou escolhe a planilha.
  O servidor não guarda segredo de ninguém (sessão em cookie cifrado), então
  pode ser hospedado sem mudança — pensado para o futuro app Android. Ver `docs/auth.md`.
- **Domínio roda no navegador.** O servidor entrega um snapshot (`/api/data`) e
  as telas calculam resumo, categorias e séries com as mesmas funções puras de
  `src/domain/`. Navegar entre meses é instantâneo, sem ir à planilha.

## Fluxo de dados

```
navegador ── GET /api/data ──► withSheets (cookie → credencial + planilha)
                                   └─► store (cache 30s, por usuário+planilha) ──► readAll
    │                              ▲
    └─ POST/PUT/DELETE ─► commands ─► plan (regras, puro) ─► upsertRows / patchRow
                              └─ patchCache: atualiza o cache com o que gravou
```

- **Leitura**: o cache evita reler a planilha (≈2 s) a cada clique. `?fresh=1`
  (botão Atualizar em *Mais*) ignora o cache.
- **Escrita** sempre parte de uma leitura **nova** (valida contra o que existe
  agora) e depois atualiza o cache e o estado do navegador com o que gravou, sem
  reler tudo.
- **Regras de escrita** ficam em `src/server/plan.ts` — funções puras, testadas
  sem rede. `commands.ts` só executa o plano.

## Regras de negócio da escrita

| Caso | Comportamento |
|---|---|
| Compra parcelada | N despesas mensais que somam exatamente o total (resto de centavos nas primeiras). O valor digitado é o **total** |
| Repetir todo mês | Regra em `Recorrências` + 1ª ocorrência com ID `<regra>_<data>_1` (o mesmo padrão do Apps Script, que gera as demais sem duplicar) |
| Pagar fatura | Transferência da conta escolhida para o cartão. O diálogo já propõe o valor da fatura fechada a pagar |
| Ajuste de saldo | Tipo próprio, valor com sinal; não é receita nem despesa |
| Editar parcela | Vale só para aquela parcela (mantém grupo, número e total) |
| Excluir | **Lógica**: marca `Excluído` e carimba; a linha continua na planilha |
| Categoria | Só em receita/despesa e do mesmo tipo do lançamento; transferência/ajuste ignoram |
| Conta arquivada | Não aceita lançamento novo; continua valendo em edição de lançamento antigo |

### Edição concorrente

Cada lançamento tem `Atualizado em`. O app leva de volta o carimbo que leu; se a
linha mudou na planilha desde então, a edição e a exclusão são recusadas com
**409** e a tela oferece "Recarregar a planilha" (nunca sobrescreve em silêncio).
Linhas digitadas à mão ganham o carimbo do Apps Script (`onEdit`).

## Rotas

| Rota | Função |
|---|---|
| `GET /api/data[?fresh=1]` | Snapshot (contas, categorias, lançamentos, recorrências, carimbos, arquivados, linhas com problema) |
| `POST /api/transactions` | Cria (inclui parcelas e recorrência) |
| `PUT /api/transactions/[id]` | Edita um lançamento (409 em conflito) |
| `DELETE /api/transactions/[id]?expected=` | Exclusão lógica (409 em conflito) |
| `POST /api/cards/pay` | Paga fatura |
| `PUT /api/recurrences/[id]` | Edita ou encerra uma recorrência (409 em conflito) |
| `POST /api/accounts`, `PUT /api/accounts/[id]` | Cria / edita / renomeia / arquiva conta |
| `POST /api/categories`, `PUT /api/categories/[id]` | Cria / edita / renomeia / move / arquiva categoria |
| `POST /api/import[?dryRun=1]` | Importa um `.mmbak` (corpo = bytes do arquivo) |

Convenções: toda rota exporta `runtime = 'nodejs'` e `dynamic = 'force-dynamic'`
(`googleapis` não roda no edge e o Next 16 não cacheia handlers por padrão, mas
isso deixa a intenção explícita); `params` é uma `Promise`; erros voltam por
`errorResponse` (`src/lib/api.ts`): 422 com `fields`, 404, 409 com `conflict`,
503 com `setup`. **Validação com os mesmos schemas** de `src/lib/schemas.ts` no
formulário e na rota: o que a interface recusa, a rota também recusa.

## Telas

| Tela | O que faz |
|---|---|
| Lançamentos (`/financas`) | Mês, 4 cartões de resumo (receitas, despesas, resultado, patrimônio), visões **Lista**, **Calendário**, **Semanal** e **Anual**, **filtro por conta** (vira extrato), busca em todos os meses; ao lado, maiores despesas do mês e faturas dos cartões com **Pagar** |
| Estatísticas (`/financas/stats`) | Despesas/receitas por categoria (rosca + subcategorias), receitas × despesas em 12 meses, patrimônio em 24 meses |
| Contas (`/financas/accounts`) | Ativos, dívidas, patrimônio, saldos por tipo; nos cartões, fatura fechada, em andamento e **Pagar**; **Nova conta**, lápis para editar e a lista de arquivadas |
| Categorias (`/financas/categories`) | Árvore de despesas e de receitas com a contagem de lançamentos; criar, subcategoria, editar, mover, arquivar |
| Mais (`/financas/more`) | **Importar backup**, linhas com problema, recorrências (clique para editar/encerrar), atalhos |

A barra lateral tem o botão **Novo lançamento**, os atalhos de navegação,
**Abrir planilha** e **Atualizar** (ignora o cache).

### Atalhos de teclado

`N` novo lançamento · `/` buscar · `Esc` fecha o diálogo ou limpa a busca ·
`Enter` salva o formulário. Os atalhos só valem fora de campos de texto e sem
diálogo aberto.

Gráficos em SVG puro (`components/charts.tsx`), sem biblioteca; nas pontas do
eixo o rótulo se alinha para dentro (centralizado seria cortado). O tema segue o
do sistema (claro/escuro).

## Quatro visões em Lançamentos

**Lista** (tabela por dia), **Calendário**, **Semanal** e **Anual**; a busca (`/`) olha
todos os meses.

- **Semanal:** semanas do mês cortadas nas bordas (a 1ª começa no dia 1, a última termina
  no fim do mês), de modo que **as semanas somam exatamente o mês**. Clicar numa semana
  lista os lançamentos dela. `weeklySummary` em `src/domain/reports.ts`.
- **Anual:** os 12 meses com receitas, despesas, resultado, taxa de poupança e patrimônio
  no fim do mês, mais o total do ano e o gráfico. Clicar num mês abre a lista dele.
  `yearSummary`; a navegação passa a ser por ano.

### Filtro por conta (extrato)

O seletor ao lado da busca restringe todas as visões (e a busca) a UMA conta,
para conferir lado a lado com o extrato do banco. Com conta escolhida:

- os cartões do topo viram **saldo inicial** (fim do mês anterior), **entradas**,
  **saídas** e **saldo final** do mês (com aviso quando inclui data futura);
- cada valor aparece com o **sinal do efeito na conta** (transferência que sai é
  negativa, a que entra é positiva) e a coluna vira **Contrapartida** (← de onde
  veio, → para onde foi);
- a faixa de cada dia mostra o **saldo no fim do dia**, o número do extrato.

Conta tudo o que mexe no saldo, inclusive o que está fora dos relatórios.
`accountStatement` (`src/domain/reports.ts`) e `effectOn` (`balances.ts`, mesma
regra de `accountBalances`). O filtro fica no `DataProvider`: sobrevive à troca
de aba; conta que some da planilha deixa de filtrar.

## Destaque de vencimento da fatura (só no app)

Quando a fatura fechada está em aberto, o app destaca: **vencida** (vermelho, "Vencida
há N dias"), **vence hoje** (vermelho) e **vence em até 3 dias** (âmbar). Aparece numa
faixa no topo de qualquer tela (com botão **Pagar**), num contador em *Contas* na
barra lateral e na borda do cartão em Lançamentos e Contas. **A planilha não destaca
nada**: é decisão deliberada.

`dueInfo` (`src/domain/card.ts`) usa o vencimento da fatura fechada **mais antiga ainda
não paga** (pelo abatimento FIFO): com duas faturas em aberto, vale a mais atrasada.
Quando não há nada a pagar (ou o cartão é novo), não destaca, mesmo depois do vencimento.

## Calendário

Grade do mês em semanas completas (domingo primeiro), com a receita e a despesa de
cada dia (mesma regra dos relatórios: ignora "fora dos relatórios", transferência e
ajuste). Clicar no dia mostra os lançamentos dele embaixo; `calendarMonth` está em
`src/domain/reports.ts`.

## Recorrências: editar e encerrar

Edita valor, descrição, próxima data e término; **conta e categoria não mudam**
(para trocar, encerre e crie outra). Encerrar = desmarcar **Ativa**: o Apps Script
para de gerar, os lançamentos já gerados continuam. A edição tem a mesma proteção
de conflito dos lançamentos. O app precisa do carimbo da recorrência desde que ela
é criada (o cache do servidor e o estado do navegador o guardam; já foi um bug).

## Contas e categorias (cadastro)

A planilha guarda **nomes**, não ids, nas colunas de conta e categoria dos
lançamentos. Por isso **renomear** (ou mover uma subcategoria para outra mãe)
reescreve todos os lançamentos e recorrências que a usam — a regra é pura e fica em
`src/server/catalog-plan.ts`, com um teste que prova que a cascata é **completa**
(depois do renome, toda linha decodifica contra o catálogo novo) e uma contra-prova
(sem ela, as linhas quebram).

- **Contas:** nome único (sem caixa/acento); cartão de crédito exige dia de
  fechamento e vencimento; cartão de débito vincula a uma conta (não a outro cartão);
  **saldo inicial** vira um *ajuste* de saldo (não é receita). Renomear avisa quantos
  lançamentos serão atualizados.
- **Categorias:** só dois níveis; nome único entre irmãs do mesmo tipo; **o tipo não
  muda depois de criada** (os lançamentos dela seriam de outro tipo e a planilha os
  rejeitaria); renomear a **mãe** atualiza também os lançamentos das filhas.
- **Arquivar** (conta ou categoria) tira das listas de escolha e dos saldos; os
  lançamentos antigos continuam valendo. Nada é apagado.
- **Ordem de gravação:** lançamentos e recorrências (com os nomes novos) primeiro,
  depois as linhas de Contas/Categorias. Se a rede cair no meio, repetir o mesmo
  pedido termina o serviço (as linhas que faltam ainda casam com o nome antigo).

## Importar backup pelo app

Mais → *Importar backup do celular*: escolhe o `.mmbak`, o app **simula** (quantos
lançamentos/contas/categorias/recorrências seriam novos) e só importa depois de
confirmar. Só **acrescenta**: o que já existe (mesmo ID) não é tocado, então edições
feitas na planilha sobrevivem a uma nova importação do mesmo backup; importar o mesmo
arquivo duas vezes não duplica. Um backup mais novo do celular acrescenta só o que é
novo. O arquivo vai para um diretório temporário apagado **sempre** no fim (dado
financeiro pessoal não pode ficar em disco). Recusa (422) arquivo vazio, texto e
SQLite que não é do Money Manager.

## Como conferir o visual

```bash
npm run dev                                   # 127.0.0.1:3000
npm run ui:snapshot -- saida.png /            # Firefox headless, 1440×900
npm run ui:snapshot -- saida.png / --click "Novo lançamento"
npm run ui:snapshot -- saida.png /financas/stats --dark
npm run ui:snapshot -- saida.png / --select "Filtrar por conta=Itaú"
```

O app exige login: o script entra sozinho montando o cookie de sessão com o
login dos scripts (`npm run auth:login`) e o `MONEY_SESSION_SECRET`.

Usa o Firefox do sistema via `puppeteer-core` (só desenvolvimento). Lições:
o campo de data mostra `mm/dd/aaaa` no Firefox sem locale pt-BR; para selecionar
o texto de um `<input>` num teste use `select()` (triple-click não funciona); e a
tabela usa `<tr role="button">`, não botões de lista.

## Fora do escopo por ora

Orçamento (ver `docs/ideas.md`); editar o **tipo** de uma
categoria existente; excluir (só arquivar) contas e categorias; uso fora do
computador (celular/hospedagem).
