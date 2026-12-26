# `scripts/` — os comandos de linha

Convenções estão em [`docs/investments/scripts.md`](../../docs/investments/scripts.md), não aqui. Este
arquivo só mapeia.

## O que tem aqui

| Arquivo | Comando |
|---|---|
| `sheet-install.ts` | `inv:install` |
| `sheet-migrate.ts` | `inv:migrate` |
| `sheet-reset.ts` | `inv:reset` |
| `sheet-style.ts` | `inv:style` |
| `verify-sheet.ts` | `inv:verify` |

## Pedidos comuns

**Novo `npm run inv:*`**: criar arquivo aqui seguindo `docs/investments/scripts.md`,
registrar em `package.json`, chamar a lógica de `src/investments/sheets/`.
