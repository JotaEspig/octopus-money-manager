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

**O app instala.** Ao criar ou escolher a planilha (e em *Mais → Automação*, e
no `npm run sheet:install`), `src/sheets/script-install.ts` usa a Apps Script API:

1. `projects.create` com `parentId` = planilha → script **vinculado**. O ID vai
   para `Config.script_id` (não existe API que liste scripts vinculados a um
   arquivo; sem isso cada chamada criaria outro projeto).
2. `projects.updateContent` com `Code.gs` + manifesto. O hash vai para
   `Config.script_hash`; se o `Code.gs` do app mudar, a próxima chamada reenvia.
3. Projeto apagado à mão (404) → cria outro.

O que continua manual, **uma vez**: abrir a planilha → menu **Money Manager →
Instalar gatilho diário** → autorizar. Gatilho de horário não pode ser criado
por API — precisa da autorização da pessoa dentro do script. O `onEdit` é
gatilho simples e funciona assim que o código chega.

Pré-requisitos de quem usa (ver `docs/auth.md`):

- Ligar a **Google Apps Script API** em `script.google.com/home/usersettings`
  (configuração da CONTA, não do projeto). Sem isso a API devolve 403 e o app
  mostra o link; o resto do app funciona.
- Não colar o script à mão numa planilha já instalada pelo app: ficariam dois
  projetos vinculados, e o `onEdit` rodaria duas vezes. Planilha antiga com
  script colado à mão: antes de ligá-la ao app, abra Extensões → Apps Script e
  apague todo o conteúdo do `Code.gs` desse projeto (e o gatilho diário dele,
  em Acionadores).

Instalação manual (sem o app) continua possível: Extensões → Apps Script →
colar `Code.gs` → Salvar → executar `installTriggers`.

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
