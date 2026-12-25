# Contrato da planilha

Fonte única: `src/sheets/schema.ts`. O codec linha ↔ domínio é `src/sheets/codec.ts`.
Regra de migração de schema: `CLAUDE.md` da raiz.

## Abas de dados (v1)

| Aba | Conteúdo |
|---|---|
| `👁️ Lançamentos` | Livro-razão. Receita, despesa, transferência e ajuste |
| `Contas` | Contas, cartões e débitos (fechamento/vencimento nos cartões de crédito) |
| `Categorias` | Receita/despesa, com categoria pai |
| `Recorrências` | Regras (o Apps Script gera as ocorrências) |
| `Config` | Chave/valor; guarda `schema_version`, `script_id` e `script_hash` (Apps Script instalado pelo app). Nome nunca muda |

Em `Lançamentos`, as colunas `Mês` e `Valor assinado` são **derivadas**
(ARRAYFORMULA no cabeçalho): o código nunca escreve nelas. `Valor assinado`
dá 0 para transferência, excluído e "fora dos relatórios".

Ainda por definir (precisam de decisão do usuário): `Orçamentos`.

## Por que a planilha guarda NOMES, não ids

Quem edita à mão digita "Itaú", não um UUID. Contas e categorias são
referenciadas por nome (sem diferenciar caixa nem acento) e o codec resolve para
id. Consequências:

- Nome de conta é único; nome duplicado vira erro de linha, não escolha silenciosa.
- Categoria "Other" existe em receita **e** em despesa (no backup real): o tipo
  do lançamento desambigua.
- Renomear uma conta tem de atualizar os lançamentos (cascata feita pelo app).

## Armadilhas do Sheets já tratadas

- **`2/5` vira 2 de maio.** Parcela usa duas colunas numéricas (`Parcela`,
  `Total de parcelas`).
- **`USER_ENTERED` interpreta tudo.** Texto começando com `= + - @` vira fórmula:
  todo texto escrito passa por `escapeSheetsFormula`.
- **Código de formato de data muda com o locale** (`aaaa-mm` em pt_BR), então
  `Mês` usa `YEAR&"-"&TEXT(MONTH;"00")`.
- **Data pode voltar como serial numérico** (leitura sem formatação): o codec
  aceita serial, `AAAA-MM-DD` e `dd/mm/aaaa`, e rejeita 31/02.
- **Intervalo aberto sempre** (`$A$2:$A`). Nunca feche em número de linha.

## Linha digitada à mão

O decode **nunca lança**: devolve `errors` por linha e a planilha continua
legível. Linha sem `ID` (digitada à mão) é reportada até o Apps Script
(`onEdit`) preencher `ID` e `Atualizado em`. `Excluído = TRUE` ignora a linha
sem validá-la.

## Abas de apresentação

Só fórmula, reconstruídas **inteiras** a cada `sheet:install` (valores, formatos,
listas e gráficos). Nunca guardam dado. Layout e fórmulas: `src/sheets/views.ts`;
instalação: `src/sheets/views-install.ts`. Única coisa preservada: o **mês
escolhido** no Painel (célula `B3`).

| Aba | Conteúdo |
|---|---|
| `Painel` | Resumo do mês escolhido, patrimônio, dívida de cartões, saldo por tipo de conta, próxima fatura de cada cartão e 3 gráficos |
| `Fluxo mensal` | 24 meses (17 para trás, o atual, 6 à frente): receitas, despesas, resultado, taxa de poupança e patrimônio no fim do mês |
| `Por categoria` | Despesas e receitas do mês por categoria, e despesas por subcategoria (via `QUERY`), com % |
| `Saldos` | Saldo de cada conta ativa hoje e com lançamentos futuros; patrimônio, ativos e dívidas |
| `Faturas` | **Seletor de cartão** (`B1`, lista suspensa) com todas as faturas do cartão escolhido: fechamento, vencimento, total, pago e situação; e, à direita, um **resumo de todos os cartões** (último fechamento, vencimento, fatura fechada a pagar, em andamento) |

### Regras que as fórmulas espelham

Espelham `src/domain/` (ver `docs/domain.md`); `npm run verify:sheet` compara
**cada número exibido** com o domínio.

- Receita/despesa dos relatórios ignoram `Fora dos relatórios` e `Excluído`.
  **Saldo** ignora só `Excluído`: "fora dos relatórios" não altera saldo.
- Transferência não é receita nem despesa; o patrimônio é receita + ajuste −
  despesa (a transferência se anula).
- Fatura: compra no dia do fechamento cai na próxima; total = despesas −
  estornos; pagamentos abatem da fatura mais antiga (FIFO).

### Armadilhas medidas

- **Ruído de ponto flutuante.** Somar centavos deixava `6e-13` em aberto, e a
  comparação `pago >= total` marcava "Parcial". Toda soma/diferença usa
  `ROUND(...;2)`.
- **`"<>"&TRUE`, nunca `"<>TRUE"`.** O texto do booleano depende do locale
  (VERDADEIRO em pt_BR). A forma com `&` também casa a célula **vazia**, então
  linha colada sem caixa de seleção não some dos totais. Testado na planilha real.
- **Data em critério de `QUERY`** usa `date 'AAAA-MM-DD'` montado com `YEAR`/
  `MONTH`/`DAY`; `TEXT(data;"yyyy-mm")` quebra com o locale.
- **Série do gráfico só ganha nome pelo cabeçalho**, então a fonte do gráfico
  inclui a linha de cabeçalho (por isso 18 meses no gráfico, não 12).
- **Filtro `ISNUMBER`** ao procurar a fatura em aberto: `"" > 0` é verdadeiro.

- **Gráfico nunca ancorado em linha congelada.** O Sheets desenha objeto
  ancorado ali fora do lugar: no Painel (3 linhas congeladas, gráficos na linha
  1) eles cobriram as tabelas inteiras. O Painel não congela linhas e os demais
  gráficos começam abaixo da área congelada; um teste (`views.test.ts`) trava
  a regressão. Para **ver** o resultado sem abrir o navegador:
  `npm run sheet:snapshot -- "Painel" arquivo.pdf` e `pdftoppm -png`. O PDF
  só exporta a área com dados, então gráficos à direita saem cortados na borda da
  página — isso é do PDF, não da planilha.
- **Gráfico: uma célula âncora por gráfico, sem deslocamento em pixels.** O
  Sheets limita `offsetXPixels`/`offsetYPixels` ao tamanho da célula âncora;
  três gráficos ancorados em F1 com offsets (580, 310) acabaram sobrepostos.
  O Painel fixa a largura das colunas dos gráficos (100px) e usa âncoras
  distintas (F1, L1, F16). `views.test.ts` calcula o retângulo em pixels de
  cada gráfico (largura das colunas + altura padrão de 21px por linha) e falha
  se dois se cruzarem ou se algum cobrir colunas de dados.
- **Conferir o visual de uma aba larga** com `sheet:snapshot`: passe o intervalo
  (`"Painel" saida.pdf A1:R36`). Em abas muito largas (`Por categoria`) o PDF ainda
  corta o gráfico da direita — é limite da exportação, não da planilha.
- **`0` em `MINIFS`/`MAXIFS` vira 30/12/1899** quando não há correspondência;
  as células auxiliares usam o formato `dd/mm/yyyy;;` (zero em branco).

### Faturas: bloco por seletor + resumo

O bloco do cartão escolhido espelha `src/domain/card.ts` e é conferido fatura
por fatura. O **resumo** (e a tabela do Painel) usa uma regra equivalente mais
simples, para qualquer número de cartões sem reinstalar:

- *Último fechamento* = o mais recente que já passou (no dia do fechamento a fatura já fechou).
- *Fatura fechada a pagar* = despesas − estornos anteriores a esse fechamento −
  todos os pagamentos, nunca negativo (o pagamento abate das faturas mais antigas).
- *Em andamento* = despesas − estornos do fechamento até hoje.

Equivale ao FIFO do domínio, **salvo** quando existe uma fatura inteira só de
estorno (total negativo): aí o domínio a trata como zero e o resumo a abate das
outras. `verify:sheet` confere o resumo contra o domínio.

A lista de cartões e o resumo vêm de `Contas` por `FILTER`: **cartão novo
aparece sozinho**. Cartão nunca usado aparece zerado (como o "Card" padrão do
app) — marque **Arquivada** em `Contas` para tirá-lo.

### Limitações conhecidas

- O resumo comporta 8 cartões e `Saldos`, 60 contas; passando disso a lista é cortada.

### Faturas: janela das 60 mais recentes

A fatura **não guarda nada**: é fórmula sobre `Lançamentos`. Por isso, quando um
cartão passa de 60 faturas, as **mais antigas saem da TELA** e as novas entram; os
lançamentos continuam na base (e o app calcula tudo a partir deles, sem limite).

- A 1ª linha é o **mais recente** entre o mês da primeira fatura e (última fatura − 59 meses).
- As faturas que saíram da janela ainda consumiram pagamento (ele abate das mais
  antigas primeiro). Uma célula auxiliar, a **semente** (`I4`), guarda o que elas
  somam e entra no abatimento da 1ª linha — sem ela, "Pago" e "Em aberto" da janela
  ficariam errados.
- A semente usa a soma líquida (despesas − estornos), como o resumo: só difere do
  FIFO exato se existir uma fatura inteira de estorno.
- Provado na planilha real forçando janelas de 6 e de 3 faturas (cartões com 16 e 7):
  totais, pagamentos e situações iguais ao domínio. `buildViews`/`installViews`/
  `verifyViews` aceitam `{ statementRows }` para repetir esse teste.
- `Fluxo mensal` mostra uma janela móvel de 24 meses.
- Conta **arquivada com saldo** some de `Saldos` mas continua no patrimônio por
  lançamentos; a célula "Diferença vs. lançamentos" (deve ser 0) denuncia isso.
- Os gráficos não são verificados automaticamente (só os números por trás deles).

## Comandos

| Comando | O que faz |
|---|---|
| `npm run auth:login [-- <ID>]` | Login com Google para os scripts; grava `secrets/oauth-token.json` e a planilha dos scripts |
| `npm run sheet:ping` | Só confere que o login dos scripts enxerga a planilha |
| `npm run sheet:install` | Cria/atualiza abas de dados (formatos, listas), **reconstrói as de apresentação** e instala/atualiza o Apps Script. Idempotente; recusa se o cabeçalho de uma aba COM dados divergir |
| `npm run sheet:import -- <backup.mmbak> [--dry-run]` | Importa o backup. **Só acrescenta**: ID que já existe é deixado como está |
| `npm run sheet:snapshot -- "<aba>" <arquivo.pdf> [A1:R36]` | Exporta uma aba como PDF (com gráficos) para conferir o visual; o intervalo opcional inclui gráficos à direita |
| `npm run verify:sheet [-- <backup.mmbak>]` | Lê tudo de volta e confere erros de linha, igualdade com o backup, saldos e fórmulas derivadas |

## Gravação

- `upsertRows` acha a linha pelo **ID** na hora de gravar (o usuário ordena e
  insere linhas) e grava tudo numa única chamada. `values.append` não serve:
  as colunas derivadas se estendem até o fim da grade.
- A grade nasce com 2000 linhas e é ampliada em lotes de 500 antes de escrever
  além do fim.
- Importar nunca sobrescreve: a pessoa pode ter editado a linha à mão.
- Nome igual com ID diferente aborta a importação (ambiguidade de nome).
- A validação de caixa de seleção preenche a coluna inteira com `FALSE`:
  `isBlankRow` trata `false` como vazio (já causou 7996 falsos problemas).

## Verificação

`npm run import:check -- <backup.mmbak>` faz, além da conferência de saldos, a
ida e volta de todos os lançamentos, contas e categorias reais pelo codec.
