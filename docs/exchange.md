# Formato de troca JSON (`src/exchange/`)

Um formato **público** para tirar dados do app e para trazer dados de outros
lugares. O app exporta nele e importa dele; quem quiser migrar de outro app
escreve um conversor que gere este JSON.

| Arquivo | O que é |
|---|---|
| `src/exchange/format.ts` | Contrato (zod). **Única fonte**: o JSON Schema sai dele |
| `src/exchange/validate.ts` | Regras que o JSON Schema não expressa |
| `src/exchange/convert.ts` | Planilha ↔ JSON (só mapeia campos) |
| `docs/octopus-money-manager.schema.json` | JSON Schema gerado (teste falha se ficar desatualizado: `UPDATE_SCHEMA=1 npx vitest run src/exchange`) |
| `docs/exchange.example.json` | Exemplo com todos os tipos (o teste confere que é válido) |

No app: *Mais → Exportar e formato JSON* (baixa dados, schema e exemplo) e
*Mais → Importar* (aceita `.json` e `.mmbak`). Rotas: `GET /api/export`,
`GET /api/export/schema` e `GET /api/export/example` (estas duas são públicas).

## Estrutura

```json
{
  "$schema": "./octopus-money-manager.schema.json",
  "format": "octopus-money-manager",
  "version": 1,
  "accounts": [], "categories": [], "transactions": [], "recurrences": []
}
```

- Valores em **centavos inteiros** (`amountCents`: R$ 12,34 = `1234`).
- Datas `AAAA-MM-DD`, sem hora nem fuso.
- Referências **por ID** (`accountId`, `categoryId`, `parentId`…).
- Campo com default pode ser omitido; campo desconhecido é **recusado** (pega erro de digitação).
- IDs: até 128 caracteres, sem espaço, sem começar com `= + - @ '`. Use algo
  estável (UUID, ou o ID do app de origem): reimportar o mesmo arquivo não duplica.

## Regras além do schema (`validate.ts`)

- ID único dentro de cada coleção.
- Referências precisam existir **no arquivo ou na planilha** (dá para importar
  só lançamentos que apontam para contas que já estão lá).
- Nome de conta único (sem diferenciar maiúsculas/acentos); nome de categoria
  único entre irmãs. A planilha referencia por NOME, então ambiguidade quebraria a leitura.
- Categoria: só dois níveis; a pai é do mesmo tipo.
- `credit_card` exige `closingDay` e `dueDay`; os outros tipos não os têm.
  `linkedAccountId` aponta para conta sem vínculo.
- Lançamento: `transfer` exige `toAccountId` (diferente da origem); só ele o tem.
  `categoryId` só em `income`/`expense`, de categoria do mesmo tipo.
  `amountCents` nunca zero; positivo, exceto em `adjustment`.
- Recorrência: `endDate` não antes de `nextDate`.
- Por fim, cada item novo passa pelo codec da planilha (grava e lê em memória):
  o que é aceito é garantidamente lido sem erro depois.

Até 50 problemas são listados de uma vez, com o caminho (`transactions[3].date`).
**Qualquer problema recusa o arquivo inteiro**: nada é gravado pela metade.

## Importação

Igual ao `.mmbak` (`src/sheets/import.ts`): simula, mostra o que entraria e só
grava ao confirmar. **Só acrescenta**: ID que já existe na planilha é ignorado,
mesmo com conteúdo diferente (a pessoa pode ter editado à mão). Arquivamento
(`archived`) e recorrência desativada (`active: false`) são preservados.

## Exportação

Lê a planilha sem cache. Linhas com erro na planilha **não entram** (o painel
avisa quantas); corrija em *Mais → Linhas com problema* antes de exportar.
Lançamentos excluídos (exclusão lógica) também não entram.

## Evolução

Campo novo e opcional: mesma `version`. Mudança incompatível: nova `version`,
e o importador converte a anterior — arquivos antigos continuam importáveis.
