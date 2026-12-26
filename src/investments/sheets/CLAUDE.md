# `src/investments/sheets/` — tudo que fala com o Google Sheets

Contrato e comportamento estão em [`docs/investments/sheets.md`](../../../docs/investments/sheets.md), não
aqui. A regra de migração de schema é regra de funcionamento, não de negócio —
está no `CLAUDE.md` da raiz. Este arquivo só mapeia.

## O que tem aqui

| Arquivo | Responsabilidade |
|---|---|
| `schema.ts` | O contrato: abas, colunas, fórmulas, formatos, intervalos nomeados |
| `bootstrap.ts` | Estrutura: cria abas, escreve fórmulas, gráficos |
| `styling.ts` | Só aparência: cores, alinhamento, listras, formatação condicional |
| `migrations.ts` | Versões do schema, backup, deriva estrutural |
| `repositories.ts` | Leitura e escrita das abas de dados |
| `export.ts` | Snapshot fiel em JSON/CSV |
| `portfolio.ts` | Ponto único onde planilha vira carteira |
| `diagnose.ts` | Diagnóstico da tela Investimentos → Planilha |
| `stats.ts` | Junta o domínio para a tela Estatísticas (sem calcular nada) |
| `client.ts` | Reexporta o contexto de `@/sheets/client` + `explainSheetsError` |
| `connect.ts` | Criar/adotar a planilha pelo app; trava contra script colado à mão |
| `script.ts` | Alvo do instalador de Apps Script (`Config` por nome de chave) |
| `reset.ts` | Lógica de `inv:reset` |

## Pedidos comuns

**Novo tipo de ativo**: `schema.ts` e `styling.ts` — ver `docs/investments/domain.md` para
o restante da cadeia.

**Nova coluna ou mudança de formato numa aba de DADOS**: `schema.ts` +
`migrations.ts` — ver a regra no `CLAUDE.md` da raiz.

**Novo indicador ou gráfico do Painel**: `bootstrap.ts` (fórmula) +
`styling.ts` (aparência). Nunca em `src/app/investimentos/`.

**Mexeu numa fórmula de apresentação**: rode `npm run inv:verify`.
