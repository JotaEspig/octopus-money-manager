# Importação do `.mmbak`

O backup é um **SQLite comum** (testado: `user_version` 19). `src/import/mmbak.ts`
abre em somente leitura (`node:sqlite`, sem dependência nativa) e devolve o
modelo do domínio. Não grava nada — quem grava é `src/server/import-db.ts`.

## Mapa do formato

| No backup | No domínio |
|---|---|
| `INOUTCOME.DO_TYPE` 0 / 1 | `income` / `expense` |
| `DO_TYPE` 3 + 4 ligados por `txUidTrans` | **um** `transfer` (origem = `assetUid` da linha 3) |
| `ctgUid = '-4'` | `adjustment` (sinal vem do `DO_TYPE`) |
| `CARD_DIVIDE_MONTH_STR = '(n/N)'` + `cardDivideUid` | `installment { groupId, number, total }` |
| uid `<regra>_<data>_<n>` | `recurrenceId` = uid da regra |
| `ASSETS.groupUid` → `ASSETGROUP.TYPE` | `AccountKind` (2 = cartão de crédito, 3 = débito…) |
| `CARD_DAY_FIN` / `CARD_DAY_PAY` | `closingDay` / `dueDay` (só cartão de crédito) |
| `ZMONEY`, `ZDATE` (texto, ms) | centavos, `YYYY-MM-DD` local |
| `ZETC.dataTypeKey` | `settings` (`start_day`, `carry_over`…) |

## Regras do importador

- **Nada some em silêncio.** O que não mapeia vira `warnings`: transferência
  órfã, conta inexistente, `DO_TYPE` ou `REPEAT_TYPE` desconhecido, categoria
  inexistente.
- Lançamento `IS_DEL` é ignorado. Categoria excluída é mantida **só se** ainda
  tem lançamento (senão o histórico perderia a categoria).
- Os `uid` originais ficam em `sourceUids` (`transaction_sources`, único por
  usuário) — reimportar o mesmo backup não duplica (`import-db.ts` só acrescenta
  IDs que ainda não existem, inclusive excluídos).

## Conferir contra o app

```bash
npm run import:check -- ~/Downloads/MMAuto*.mmbak [AAAA-MM-DD]
```

Mostra contagens, saldo por conta, faturas por cartão e avisos. Compare o saldo
de algumas contas com a tela de Contas do app no mesmo dia.

O `.mmbak` tem dado financeiro pessoal: nunca versione (`backups/` e `*.mmbak`
estão no `.gitignore`).
