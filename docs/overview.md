# Visão geral (`/visao-geral`)

A única tela que lê as **duas** áreas. É **só leitura**: lançar e editar
acontece dentro de Finanças e de Investimentos.

| Peça | Onde |
|---|---|
| Regra (pura, testada) | `src/overview/overview.ts` (`buildOverview`) |
| Rota | `src/app/api/overview/route.ts` (`GET /api/overview[?fresh=1]`) |
| Tela | `src/app/visao-geral/page.tsx` |

## Não recalcula nada

Cada número vem da autoridade do seu módulo; a Visão geral só soma:

- **Finanças**: `accountOverview` (saldos na data de hoje) e `netWorthSeries` /
  `monthlySeries` de `src/domain/reports.ts` — os mesmos da tela Estatísticas.
- **Investimentos**: `loadPortfolio` (`PortfolioSummary.totalBRL` e `byClass`) e
  o histórico diário do banco (`readHistory`) — os mesmos do MCP.

Não existe fórmula duplicada aqui.

## Regras

- **Patrimônio total** = patrimônio de Finanças + valor da carteira.
- **Patrimônio de Finanças** = saldo de TODAS as contas na data de hoje
  (lançamento futuro não conta), com cartões negativos quando há fatura. Conta
  em dólar entra convertida pela PTAX de hoje; no histórico mensal, pela do fim
  do mês (`docs/domain.md`, "Moedas e câmbio"). Inclui
  as contas do tipo `investment`: são o **caixa da corretora**, e a carteira
  guarda só os ativos — não há dupla contagem. Cada compra tira do caixa e põe
  na carteira o mesmo valor; venda e provento fazem o inverso
  (`docs/domain.md`, "Caixa da corretora"). A rota lê o Finanças com
  `withTrades`.
- **Composição** ("Onde está o patrimônio"): só o positivo, por grupo de conta
  (Contas, Poupança/Reserva, Conta investimento, Dinheiro, Outros) e por classe
  de ativo. Dívidas aparecem à parte. O centro da rosca é "Bruto" (antes das
  dívidas), por isso difere do total.
- **Histórico mensal (24 meses)**:
  - Finanças: projeção do ledger no fim de cada mês (`netWorthSeries`).
  - Carteira: o último ponto do histórico diário dentro do mês (`docs/data.md`).
    Mês sem ponto fica `null` — não se repete o valor anterior nem se inventa
    zero. Com o histórico recalculado, buraco só existe antes da 1ª operação.
  - Mês corrente: o valor de agora dos dois lados.
  - Total do mês só existe quando todos os módulos presentes têm valor.
- **Área sem dados ou que falhou** não entra no total (nem como zero) e a
  tela diz por quê, com link para a área. A falha de uma não derruba a outra
  (`Promise.allSettled` na rota).
- **Fluxo**: receitas × despesas dos últimos 12 meses, de Finanças.
