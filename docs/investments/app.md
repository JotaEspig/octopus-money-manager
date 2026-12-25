# Comportamento — `src/app/investimentos/`

## A decisão que define esta pasta

**A interface NÃO tem dashboard, e isso é deliberado.** O painel é a planilha.
Duplicar gráfico e alocação aqui significaria manter dois lugares que calculam a
mesma coisa e divergem no arredondamento. O botão "Abrir planilha" resolve
melhor. Se pedirem um dashboard, questione antes de construir.

A interface é um **livro-caixa**: cadastrar operação, conferir o que entrou,
desfazer erro de digitação, exportar. Mais nada.

A exceção consciente é a **Visão geral** (`src/app/visao-geral/`, regra em
`docs/overview.md`): ela mostra só o TOTAL da carteira e a divisão por classe,
lidos de `loadPortfolio` (a autoridade em `src/investments/domain/`), mais o
histórico já gravado na aba Histórico. Nada de fórmula ou alocação recalculada
ali — o detalhe continua sendo a planilha.

## Convenções das rotas

Toda rota que fala com o Sheets precisa de:

```ts
export const runtime = 'nodejs'      // googleapis não roda no edge
export const dynamic = 'force-dynamic'
```

Erro sempre volta por `errorResponse` (`@/investments/lib/api`, que estende o de `@/lib/api`), que traduz o tipo em status
e mensagem acionável — 503 com `setup: true` quando é configuração, 422 com
`fields` quando é validação. Nunca deixe vazar "Internal Server Error" quando a
causa é um compartilhamento esquecido.

Validação com os schemas de `@/investments/lib/schemas`, os MESMOS que o formulário usa: o
que a interface recusa, a rota também recusa. Uma chamada por curl não pode
gravar o que o form não deixaria.

## Convenções da interface

**Acesso pelo login com Google**, o mesmo da área de Finanças (`docs/auth.md`).
Cada rota pega a planilha da sessão com `investmentsSheets()`
(`src/server/request.ts`); sem login vira 401 e sem planilha vira 409 com
`needs: 'spreadsheet'`, e o `InvestmentsShell` mostra a tela certa no lugar.
Não há mais service account nem `.env` com ID de planilha.

**A moeda vem do ativo, nunca é campo solto.** Deixá-la separada só criaria a
chance de cadastrar compra de AAPL em reais. Pelo mesmo motivo o câmbio some
quando a operação já é em BRL.

**Desfazer é para erro de digitação**, não para registrar venda — para isso
existe o tipo `sell`. Por isso o botão só aparece nas operações recentes.

**Falha de peça secundária não derruba a tela.** A lista de abas do seletor de
CSV, por exemplo, falha em silêncio e apenas some — não vira erro de página.
