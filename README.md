<div align="center">

# 🐙 Octopus

**Finanças pessoais e investimentos com o Google Sheets como fonte de verdade.**

Duas planilhas suas no Google Drive, editáveis à mão, e um app que lança, confere e mostra o todo.

![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square&logo=typescript)
![Vitest](https://img.shields.io/badge/testes-vitest-6E9F18?style=flat-square&logo=vitest)

</div>

---

## O que é

Um app com menu principal e três áreas:

| Área | O que faz | Planilha |
|---|---|---|
| 📊 **Visão geral** | Patrimônio total (contas + carteira), evolução em 24 meses, onde está o dinheiro, receitas × despesas. Só leitura. | lê as duas |
| 💳 **Finanças** | Contas, cartões e faturas, lançamentos, parcelas, recorrências, estatísticas — no estilo do Money Manager (Realbyte). | Money Manager |
| 📈 **Investimentos** | Livro-caixa da carteira: ações BR e exterior, FIIs, renda fixa (marcação na curva, IPCA+), preço médio pela regra da RFB. | Carteira |

Cada planilha tem um **Apps Script** que o próprio app instala: o de finanças
gera as recorrências e carimba linhas digitadas à mão; o de investimentos busca
CDI e IPCA, marca a renda fixa na curva e grava o histórico do patrimônio —
tudo na nuvem do Google, com o app desligado.

Dois servidores **MCP** dão a um agente (Claude Code) acesso aos números reais:
`money-manager` (lê e lança) e `carteira` (só leitura, usado pelo agente
`consultor-investimentos`).

> Este repositório absorveu o antigo
> [`octopus-investments-manager`](https://github.com/JotaEspig/octopus-investments-manager),
> que está arquivado.

## Começando

```bash
npm install
cp .env.example .env.local     # cliente OAuth do Google — passo a passo em docs/auth.md
npm run dev                    # http://127.0.0.1:3000
```

1. Entre com a conta Google.
2. Configure as duas planilhas: **criar nova** ou **escolher do Drive** (uma que
   você já usa). O app instala as abas e o Apps Script.
3. Em cada planilha, uma vez: ative o gatilho diário pelo menu
   (**Money Manager → Instalar gatilho diário** e **Carteira → Ativar
   atualização diária**). A API do Google não cria gatilhos de tempo.

### Migrando do `octopus-investments-manager`

A planilha de investimentos antiga continua valendo — nada é recriado.

1. Em Investimentos, use **Escolher do Drive** e selecione a planilha (o login
   com Google só enxerga planilhas criadas pelo app ou escolhidas nele).
2. Se ela tem o Apps Script colado à mão, o app avisa e não instala outro por
   cima: desative a atualização diária, apague o projeto antigo (Extensões →
   Apps Script) e clique em **Instalar script** na tela Planilha.
3. Para os scripts e o MCP: `npm run auth:login -- --investimentos <ID>` e
   `./install.sh` (registra o MCP `carteira` a partir deste repositório).
   A service account e o `~/.config/carteira/config.json` não são mais usados.

## Comandos

| Comando | O que faz |
|---|---|
| `npm run dev` | Sobe o app em 127.0.0.1:3000 |
| `npm test` / `npm run typecheck` | Testes (sem rede) e tipos |
| `npm run auth:login -- --financas <ID> --investimentos <ID>` | Login dos scripts e MCPs |
| `npm run verify:sheet` / `npm run inv:verify` | Confere fórmulas da planilha contra o código |
| `npm run sheet:install` / `npm run inv:install` | Reinstala estrutura e script de cada planilha |
| `npm run inv:migrate` | Migra o schema da planilha de investimentos (com backup) |
| `npm run mcp` / `npm run mcp:investments` | Servidores MCP |
| `./install.sh` | Instala agente, skills e o MCP `carteira` no Claude Code |

## Documentação

O mapa do código está no [`CLAUDE.md`](CLAUDE.md); as regras de negócio, em
[`docs/`](docs/) — finanças na raiz, investimentos em
[`docs/investments/`](docs/investments/), a soma das duas em
[`docs/overview.md`](docs/overview.md).
