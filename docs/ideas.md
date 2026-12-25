# Ideias (não implementadas)

Coisas que foram discutidas e **deliberadamente deixadas de fora**. Não são
pendências: só ficam aqui para não se perderem. Antes de implementar, reconfirme
com o usuário.

## Orçamento (aba `Orçamentos`)

**Decisão (2026-12):** não fazer agora.

### O que é

O recurso "Orçamento" do Money Manager (Realbyte): compara o que se **planejou
gastar** com o que se **gastou**, por categoria. Pelo que a
[App Store](https://apps.apple.com/app/id560481810) e o
[site da Realbyte](https://www.realbyteapps.com/) descrevem:

- orçamento por categoria (ex.: Alimentação R$ 800/mês);
- períodos semanal, mensal e anual (o site confirma só o mensal por categoria);
- gráfico de orçado × gasto.

### Como seria aqui

1. **Aba de dados `Orçamentos`**, editável à mão como as demais: uma linha por
   categoria e período, com o valor planejado. Entra no contrato
   (`src/sheets/schema.ts`) com migração (`SCHEMA_VERSION` + `migrations.ts`) e
   no `Code.gs` (colunas duplicadas).
2. **Aba de apresentação** (fórmulas, reconstruída pelo instalador), para o mês
   escolhido no Painel, por categoria: orçado, gasto, saldo (ou estouro) e % consumido,
   com cor (verde/amarelo/vermelho). O gasto reutiliza a mesma regra dos
   relatórios (ignora `Excluído` e `Fora dos relatórios`).
3. **Painel:** resumo ("usou 72% do orçamento do mês") e gráfico orçado × gasto.
4. **Importação do backup**, se houver orçamentos nele — as tabelas são
   `BUDGET` e `BUDGET_AMOUNT`.

### Por que ficou para depois

O backup usado no desenvolvimento **não tem nenhum orçamento** (`BUDGET` e
`BUDGET_AMOUNT` vazias), então não há dado real para validar o formato nem o
comportamento (como o total se relaciona com os por categoria, se o valor se
repete todo mês, se a sobra passa para o mês seguinte).

### Perguntas em aberto

1. O usuário usa orçamento no app? Quais períodos importam (só mensal)?
2. Orçamento por categoria, total, ou os dois (teto geral + limites)?
3. O valor se repete todo mês ou muda mês a mês? A sobra acumula?

### Sugestão se um dia for feito

Começar pelo **mensal por categoria**, valor repetido todo mês e com ajuste de um
mês específico: cobre o uso mais comum e é o que o site confirma.
