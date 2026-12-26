<div align="center">

# 🐙 Octopus

**Finanças pessoais e investimentos num app só.**

Lança, confere e mostra o todo — e se mantém em dia sozinho quando você abre.

![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square&logo=typescript)
![SQLite](https://img.shields.io/badge/SQLite-libSQL-003B57?style=flat-square&logo=sqlite)
![Vitest](https://img.shields.io/badge/testes-vitest-6E9F18?style=flat-square&logo=vitest)

</div>

---

## O que é

Um app com menu principal e três áreas:

| Área | O que faz |
|---|---|
| 📊 **Visão geral** | Patrimônio total (contas + carteira), evolução em 24 meses, onde está o dinheiro, receitas × despesas. Só leitura. |
| 💳 **Finanças** | Contas, cartões e faturas, lançamentos, parcelas, recorrências, estatísticas — no estilo do Money Manager (Realbyte). |
| 📈 **Investimentos** | Livro-caixa da carteira (ações BR e exterior, FIIs, renda fixa com marcação na curva e IPCA+), estatísticas contra o CDI, metas de alocação. |

Os dados ficam num **banco SQLite local** (`data/octopus.db`). Nada roda com o
app fechado: ao abrir, ele gera as recorrências vencidas, busca as cotações
que faltam (Yahoo, brapi, Banco Central) e recalcula o histórico do patrimônio
— inclusive o efeito de operações lançadas com data retroativa.

**Backup no Google Drive (opcional):** "Conectar Google Drive" no menu
principal. Um backup ao entrar no app (no máximo um por dia) e um semanal com
ele rodando; o app só vê os arquivos que ele mesmo cria.

Dois servidores **MCP** dão a um agente (Claude Code) acesso aos números reais:
`money-manager` (lê e lança) e `carteira` (só leitura, usado pelo agente
`consultor-investimentos`). Eles abrem o mesmo banco e também põem o dia em dia
antes de responder.

> Até dez/2026 os dados viviam em duas planilhas do Google Sheets. A saída
> está registrada em [`docs/plano-migracao-banco.md`](docs/plano-migracao-banco.md);
> o código da época, com o importador, está na tag `ultima-versao-com-planilha`.
> Este repositório absorveu o antigo
> [`octopus-investments-manager`](https://github.com/JotaEspig/octopus-investments-manager),
> que está arquivado.

## Começando

```bash
npm install
cp .env.example .env.local     # cliente OAuth do Google — passo a passo em docs/auth.md
npm run dev                    # http://127.0.0.1:3000
```

Entre com a conta Google. O banco é criado na primeira vez (as migrações rodam
sozinhas). Para trazer dados: **Finanças → Mais → Importar** aceita o backup
`.mmbak` do Money Manager do celular e o JSON do formato de troca.

Agente e MCP da carteira: `./install.sh`. MCP de finanças: `docs/mcp.md`.

## Comandos

| Comando | O que faz |
|---|---|
| `npm run dev` | Sobe o app em 127.0.0.1:3000 |
| `npm test` / `npm run typecheck` | Testes (sem rede) e tipos |
| `npm run db:generate` | Gera a migração depois de mudar `src/db/schema.ts` |
| `npm run import:check -- <arquivo.mmbak>` | Confere um backup do Money Manager sem gravar nada |
| `npm run mcp` / `npm run mcp:investments` | Servidores MCP |
| `npm run auth:login` + `npm run ui:snapshot` | Screenshots do app pela linha de comando |
| `./install.sh` | Instala agente, skills e o MCP `carteira` no Claude Code |

## Documentação

O mapa do código está no [`CLAUDE.md`](CLAUDE.md); as regras, em
[`docs/`](docs/) — comece por [`docs/data.md`](docs/data.md) (o banco, a
recuperação ao abrir, o mercado e o backup).
