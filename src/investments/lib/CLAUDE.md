# `src/investments/lib/` — utilitários compartilhados

Comportamento está em [`docs/investments/lib.md`](../../../docs/investments/lib.md), não aqui. Este
arquivo só mapeia.

## O que tem aqui

| Arquivo | O que é |
|---|---|
| `money.ts` | Arredondamento e comparação de dinheiro, `parseNumber` |
| `dates.ts` | `today()` no fuso de São Paulo, `toISO` |
| `fx.ts` | PTAX do Banco Central |
| `schemas.ts` | Zod compartilhado entre formulário e API |
| `api.ts` | `errorResponse` — o de `@/lib/api` + erro da PTAX (502) |

## Pedidos comuns

**Novo tipo de ativo com ticker de forma diferente** (ex.: cripto): lista de
permitidos em `schemas.ts`.

**Novo campo em qualquer formulário**: passa por `schemas.ts` antes de chegar
em `src/investments/components/` ou nas rotas.
