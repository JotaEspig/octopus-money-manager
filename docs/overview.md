# Visão geral (`/visao-geral`)

A única tela que lê as **duas** planilhas. É **só leitura**: lançar e editar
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
  a aba Histórico (`readPerformanceSeries`) — os mesmos do MCP e da planilha.

Por isso não há `verify:*` próprio: não existe fórmula duplicada aqui.

## Regras

- **Patrimônio total** = patrimônio de Finanças + valor da carteira.
- **Patrimônio de Finanças** = saldo de TODAS as contas na data de hoje
  (lançamento futuro não conta), com cartões negativos quando há fatura. Inclui
  as contas do tipo `investment`: no Money Manager elas são dinheiro parado em
  corretora, coisa que a carteira não registra — não há dupla contagem.
  (Decisão do usuário em 2026-12-25. Se um dia a carteira passar a registrar
  caixa de corretora, rever.)
- **Composição** ("Onde está o patrimônio"): só o positivo, por grupo de conta
  (Contas, Poupança/Reserva, Conta investimento, Dinheiro, Outros) e por classe
  de ativo. Dívidas aparecem à parte. O centro da rosca é "Bruto" (antes das
  dívidas), por isso difere do total.
- **Histórico mensal (24 meses)**:
  - Finanças: projeção do ledger no fim de cada mês (`netWorthSeries`).
  - Carteira: o ÚLTIMO snapshot da aba Histórico dentro do mês. Mês sem
    snapshot fica `null` — não se repete o valor anterior nem se inventa zero.
    Buraco se conserta na planilha (Carteira → Reconstruir meses faltantes).
  - Mês corrente: o valor de agora dos dois lados.
  - Total do mês só existe quando todos os módulos presentes têm valor.
- **Módulo sem planilha ou que falhou** não entra no total (nem como zero) e a
  tela diz por quê, com link para a área. A falha de uma planilha não derruba a
  outra (`Promise.allSettled` na rota).
- **Fluxo**: receitas × despesas dos últimos 12 meses, de Finanças.
