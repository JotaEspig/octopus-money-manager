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
| `transfer` | origem → destino | UMA linha (o app grava duas; o importador funde) |
| `adjustment` | soma (com sinal) | correção de saldo; **não é renda nem gasto** |

Saldo é sempre **projeção** do ledger (`balances.ts`), nunca campo gravado.
`asOf` exclui o futuro: parcelas e recorrências já lançadas não são saldo de hoje.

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
