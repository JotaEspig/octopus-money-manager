# Regras de domínio

Tudo aqui foi **validado contra um backup real** do Money Manager (Realbyte),
não suposto. O código e os testes são a fonte da verdade; este arquivo guarda o
*porquê*.

## Dinheiro e datas

- Dinheiro é **inteiro em centavos** (`src/lib/money.ts`). Float só na borda.
- Data é `YYYY-MM-DD` no relógio de parede do usuário. O backup guarda epoch em
  ms (UTC); converte-se para `America/Sao_Paulo` na importação — uma despesa
  às 23h de dia 8 no Brasil é 02h UTC do dia 9 e **precisa** ficar no dia 8.

## Tipos de lançamento

| Tipo | Efeito | Observação |
|---|---|---|
| `income` | soma na conta | valor positivo |
| `expense` | subtrai da conta | valor positivo |
| `transfer` | origem → destino | UMA linha (o app grava duas; o importador funde). Entre moedas é câmbio: `toAmountCents` |
| `adjustment` | soma (com sinal) | correção de saldo; **não é renda nem gasto** |

Saldo é sempre **projeção** do ledger (`balances.ts`), nunca campo gravado.
`asOf` exclui o futuro: parcelas e recorrências já lançadas não são saldo de hoje.

## Moedas e câmbio (`fx.ts`)

Decisão do usuário em 2026-12-25 (para a Avenue: "Avenue (real)" recebe a
remessa, "Avenue (dólar)" paga as compras).

- **Cada conta tem moeda** (`BRL` ou `USD`, `ACCOUNT_CURRENCIES`). Saldo,
  extrato e valores de lançamento ficam na moeda da conta. Cartão só em reais.
  A moeda se escolhe na criação e só muda enquanto a conta não tem lançamento
  próprio (operações da carteira não contam: são recalculadas).
- **Câmbio é uma transferência entre contas de moedas diferentes.**
  `amountCents` é o que sai (moeda da origem), `toAmountCents` o que entra
  (moeda do destino, obrigatório nesse caso). A taxa é a razão entre os dois,
  e a tela a mostra em reais por unidade. Na mesma moeda, `toAmountCents` não
  existe. Câmbio não pode ser recorrente (a cotação muda a cada vez).
- **O que soma contas converte para reais:**
  - saldo em moeda estrangeira, pela cotação da data em que se olha (Contas e
    Visão geral usam a de hoje; o patrimônio de um mês, a do fim do mês);
  - receita/despesa em moeda estrangeira, pela cotação do DIA do lançamento
    (`brlCents`, preenchido na leitura); é o que os relatórios somam.
- **Cotação**: PTAX de venda (`fx_rates`, a mesma da carteira), a do dia ou a
  última antes dele. A recuperação ao abrir busca a PTAX também das moedas das
  contas. Sem PTAX nenhuma, vale a taxa implícita dos câmbios lançados.

## Caixa da corretora: operações do Investimentos (`trade-entries.ts`)

Decisão do usuário em 2026-12-25: cada operação da carteira aponta para uma
conta do tipo `investment` (`trades.account_id`), que é o **caixa daquela
corretora**. A carteira guarda os ativos; a conta guarda o dinheiro parado.

| Movimento | No Finanças |
|---|---|
| Aporte (banco → corretora) | `transfer` comum, lançado à mão |
| Compra | `adjustment` negativo na conta da corretora: valor + taxas |
| Venda, dividendo, juros | `adjustment` positivo: valor − taxas |

- O valor vem de `tradeCashCents` (`src/investments/domain/cash.ts`), na moeda
  da CONTA. Corretora no exterior tem conta em dólar: a operação em US$ entra
  pelo valor nativo, e a conversão é o câmbio (real → dólar) lançado no
  Finanças. Conta em reais com operação em dólar converte pelo câmbio da
  operação (aproximado); conta em dólar com operação em reais é recusada.
- É `adjustment` porque dinheiro virando ativo não é gasto (nem o provento
  é receita do Finanças: rendimento é assunto da carteira). Fica fora de
  receitas/despesas dos relatórios e o patrimônio de Finanças cai o que a
  carteira sobe.
- **Projeção, não registro.** `readFinance(db, user, { withTrades: true })`
  junta esses lançamentos (id `trade:<id>`, campo `tradeId`) ao ledger; nada é
  gravado em `transactions`. App, MCP e Visão geral leem assim; importação e
  recuperação ao abrir leem sem, para nunca persistir uma projeção. A
  exportação JSON os deixa de fora.
- Não se edita nem se apaga pelo Finanças (`assertNotFromTrade`): desfaz-se a
  operação no Investimentos. Uma conta com operações ligadas não deixa de ser
  do tipo Investimento.
- Operação antiga sem conta (`account_id` nulo) não mexe em saldo nenhum. A
  passagem do histórico é o `npm run link:brokers` (simula; `--apply` grava).

## Cartão de crédito (`card.ts`)

- O cartão é uma conta que fica **negativa** com dívida.
- **Pagar a fatura é uma transferência** conta → cartão (o botão "Pay" do app).
- **Compra no dia do fechamento vai para a PRÓXIMA fatura.** Fechamento dia 9:
  compra de 8/mar → fatura de março; de 9/mar → abril. Validado contra 28
  pagamentos de 3 cartões; a convenção inclusiva errava dois meses.
- **Fatura = despesas − estornos** (receita lançada no cartão). Foi o que
  explicou a única divergência do backup (um estorno lançado como receita no cartão).
- Vence no mês do fechamento se `dueDay > closingDay`, senão no seguinte.
- Pagamentos abatem da fatura **mais antiga** para a mais nova (FIFO), sem
  depender do mês em que o usuário pagou.

### Situação do vencimento (`dueInfo`)

`overdue` (venceu e continua em aberto), `today`, `soon` (até 3 dias), `upcoming` e
`none` (nada a pagar). Usa o vencimento da fatura fechada **mais antiga** ainda não
paga, não o da última. É só apresentação do app; nenhuma regra de saldo depende disso.

## Parcelas (`installments.ts`)

N despesas mensais que **somam exatamente** o total (resto de centavos vai para
as primeiras). O app grava todas de uma vez. Cada parcela cai na fatura do mês
da sua própria data.

## Pendências de definição

- **Renda nos relatórios.** No backup, "receita" mistura salário real com
  ajustes manuais de saldo ("ajuste de saldo", "normalização"), resgates
  ("investimentos vendidos") e reembolsos de amigos (categoria `Loan`). Só o
  ajuste com categoria `-4` é detectável sozinho.
## Validação contra o app

Os saldos de três contas calculados pelo importador (em 2026-12-20) bateram com
os que o app do celular mostrava. Confirma datas/fuso, ajustes de saldo e
transferências fundidas. Ainda não conferido: saldo de cartão de crédito (o app
pode exibir a dívida de forma diferente).
