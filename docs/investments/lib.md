# Comportamento — `src/investments/lib/`

Sem regra de negócio aqui (essa mora em `domain/`) e sem acesso a dados (esse
mora em `data/` e `src/db/`). Só ferramentas.

## `money.ts`

Usamos `number` com arredondamento explícito nas fronteiras, não biblioteca
decimal — decisão consciente para esta escala. A consequência tem que ser
respeitada:

**Nunca compare dinheiro com `===`.** Use `equals()`. E `round()` arredonda
meio-para-cima em valor absoluto, corrigindo o caso clássico em que `1.005` é
representado como `1.00499999999999989`.

`parseNumber` aceita `"1.234,56"` e `"1,234.56"` — o que é digitado ou
importado varia, e adivinhar errado troca a casa decimal.

## `dates.ts`

**ISO `yyyy-mm-dd` em todo lugar.** `today()` é o dia no fuso de São Paulo —
era em UTC, e depois das 21h já devolvia o dia seguinte (corrigido na migração
para o banco, quando o histórico passou a ser diário).

## `fx.ts`

PTAX de venda do Banco Central, API aberta. Duas ressalvas que devem aparecer
para o usuário, não serem escondidas: a PTAX do dia só sai à tarde (cadastro de
manhã traz a do dia anterior), e para IR de ativo no exterior a RFB tem regras
próprias sobre qual PTAX usar. O campo no formulário é editável por isso.

## `schemas.ts`

Zod compartilhado entre formulário e API. O ticker tem lista de permitidos
porque tem forma conhecida e vira a chave das operações e o ticker pedido às
fontes de cotação. Texto livre (nome, emissor, observação) **não** se bloqueia.
