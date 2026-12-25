# Apps Script (`apps-script/Code.gs`)

Roda **dentro da planilha**, no servidor do Google, sem depender do PC nem do
app. Faz só o que precisa estar perto da planilha; regra financeira fica em
`src/domain/` (diferente do Octopus Investments, aqui não há cálculo duplicado
para vigiar).

## O que faz

| Função | Gatilho | Efeito |
|---|---|---|
| `onEdit` | edição feita por PESSOA na interface | Preenche `ID` e `Atualizado em` da linha digitada. Troca o ID de linha copiada/colada (que ficaria duplicado) e limpa o `Origem` da cópia |
| `generateRecurrences` | diário (~3h) ou pelo menu | Cria os lançamentos das regras mensais vencidas. ID `<regra>_<data>_1`, então rodar duas vezes não duplica. Recupera meses perdidos (teto de 36) e desativa a regra ao passar de `Termina em` |
| `onOpen` / `installTriggers` | — | Menu "Money Manager" e criação do gatilho diário (sem duplicar) |

`onEdit` **não dispara para escrita via API**: o app grava ID e carimbo por conta
própria (`src/sheets/codec.ts`).

## Instalação

1. Planilha → **Extensões → Apps Script**.
2. Apague o conteúdo do editor, cole `apps-script/Code.gs`, **Salvar**.
3. Selecione `installTriggers` e **Executar**; autorize quando pedir.
4. Recarregue a planilha: aparece o menu **Money Manager**.

O `onEdit` funciona sozinho; só a recorrência diária precisa do passo 3.

## Duplicação consciente

`SHEETS` e `COLUMNS` em `Code.gs` repetem `src/sheets/schema.ts` (não dá para
importar TypeScript lá dentro). `src/apps-script/code.test.ts` falha se
divergirem, e confere que o codec do app lê as linhas que o script gera.
**Mexeu no schema das abas de dados? Mexa no `Code.gs` também.**

## Limitações conhecidas

- **Dia 29–31:** a regra não guarda o dia-âncora. Dentro de uma execução o dia
  não deriva (31/jan → 28/fev → 31/mar), mas se a regra for processada em
  fevereiro e a próxima data gravada for 28/fev, os meses seguintes saem no dia 28.
- Só `Mensal` é gerada. Frequência `Desconhecida` (importada de tipo que o
  importador não reconheceu) é ignorada.
- O script não tem como validar nome de conta/categoria; isso é do codec e
  aparece em `verify:sheet`.
