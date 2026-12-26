# `src/market/` — dados de mercado de fora (fase 2 do plano)

Plano em [`docs/plano-migracao-banco.md`](../../docs/plano-migracao-banco.md). Este arquivo só mapeia.

| Arquivo | O que é |
|---|---|
| `http.ts` | `getJson` (tempo-limite, novas tentativas, `fetch` substituível), `localDate` no fuso da bolsa |
| `yahoo.ts` | Fechamentos (fonte principal). Desfaz o ajuste de desdobramento e converte centavos (GBp) |
| `brapi.ts` | Reserva para a B3 (fechamento real). `BRAPI_TOKEN` opcional |
| `bcb.ts` | CDI (SGS 12), IPCA (SGS 433), PTAX de fechamento — em fração |
| `tickers.ts` | Chave da série (`WEGE3@b3`) e bolsas a tentar (cadastro primeiro, depois as da mesma moeda) |
| `sync.ts` | Busca SÓ o que falta e grava no banco (`syncMarketForUser`) |
| `fixtures/` | Respostas reais gravadas das fontes — os testes não usam rede |

## Regras

- **Preço guardado é o REAL do dia**: o Yahoo devolve ajustado por
  desdobramento; `yahoo.ts` desfaz com os eventos (`market_splits`). Por isso o
  pedido ao Yahoo sempre vai até HOJE.
- Às fontes vão só ticker e datas, com User-Agent genérico.
- Fonte mudou de formato? Grave uma resposta nova em `fixtures/` e ajuste o parser
  com teste — nunca afrouxe o parser para "aceitar qualquer coisa".
- Câmbio é a PTAX de fechamento (a mesma do formulário de operação). A planilha
  usava o GOOGLEFINANCE ao vivo; a diferença fica em torno de 1%.
