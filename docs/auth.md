# Login com Google e acesso à planilha

Quem usa o app só **entra com Google** e **cria ou escolhe** a planilha. Não há
service account, chave em disco nem `.env` por usuário.

## Como funciona

```
navegador ─► /api/auth/login ─► Google (consentimento) ─► /api/auth/callback
                                                           │ troca code → tokens
                                                           └► cookie mm_session (cifrado)
navegador ─► /api/* ─► withSheets: cookie → refresh token → OAuth2Client ─► Sheets / Apps Script API
```

- **Sessão** (`src/server/session.ts`): cookie `httpOnly`, AES-256-GCM com
  `MONEY_SESSION_SECRET`, contendo refresh token, e-mail e a planilha de cada módulo (`spreadsheets: { finance?, investments? }`). Cookie de antes da Visão geral, com `spreadsheetId` solto, é lido como a de finanças.
  Sem banco: o servidor não guarda segredo de ninguém e pode ser hospedado.
  Trocar o segredo derruba todas as sessões (todos entram de novo).
- **Por requisição** (`src/server/request.ts`): `withSheets` abre a sessão e
  roda o handler num `AsyncLocalStorage` com o contexto (credencial + planilha).
  `commands.ts` e `store.ts` só chamam `getContext()`. O cache é por
  usuário+planilha. O `OAuth2Client` é reaproveitado por refresh token, para não
  pedir access token a cada clique.
- **Erros que viram tela**: sem sessão → 401 `needs: login` (tela de login);
  sem planilha → 409 `needs: spreadsheet` (tela de escolha). Refresh token
  revogado (`invalid_grant`) também vira 401.
- **O navegador não fala com as APIs de dados.** A única exceção é o Google
  Picker, que recebe um access token de ~1 h por `/api/session/token`.

## Escopos

| Escopo | Para quê | Classe |
|---|---|---|
| `drive.file` | Ler/gravar só as planilhas **criadas pelo app ou escolhidas no Picker** | não sensível |
| `script.projects` | Criar/atualizar o Apps Script vinculado (`docs/apps-script.md`) | sensível |
| `openid email` | Mostrar com qual conta entrou | básico |

Consequências do `drive.file`:

- Uma planilha só fica acessível depois de **criada pelo app** ou **escolhida no
  Picker** (com o `appId` = número do projeto). Colar um ID não basta: dá 403/404,
  e o app pede para escolher de novo.
- Os scripts de linha de comando usam o **mesmo cliente OAuth**, então enxergam
  as mesmas planilhas.

O consentimento é granular: a pessoa pode desmarcar permissões. Sem `drive.file`
o callback recusa o login; sem `script.projects` o app funciona, mas o script
não é instalado (aviso na tela).

## Publicação do app OAuth (importante)

Em status **"Teste"** o Google expira a autorização em **7 dias**, qualquer que
seja o escopo, e limita a 100 usuários de teste. Para não ter de entrar toda
semana, publique como **"Em produção"**. Como `script.projects` é sensível, sem
verificação o Google mostra a tela "o Google não verificou este app" (clique
em Avançado → Acessar) e limita a 100 usuários. Para uso pessoal, isso basta.
Para distribuir (Android público), é preciso passar pela verificação.

## Configurar no Google Cloud (uma vez, quem desenvolve)

1. **Projeto**: use um projeto novo (isolado do Octopus Investments) ou o
   mesmo, se quiser um único login para os dois apps.
2. **APIs**: em *APIs e serviços → Biblioteca*, ative **Google Sheets API**,
   **Google Drive API**, **Google Picker API** e **Apps Script API**.
3. **Tela de consentimento** (*Google Auth Platform*):
   - Tipo **Externo**. Nome do app, e-mail de suporte.
   - *Acesso a dados*: adicione `.../auth/drive.file`, `.../auth/script.projects`,
     `openid`, `email`.
   - *Público*: **Publicar app** (Em produção). Veja a seção acima.
4. **Cliente OAuth** (*Clientes → Criar cliente*): tipo **Aplicativo da Web**.
   - Origens JavaScript autorizadas: `http://127.0.0.1:3000` (o Picker exige).
   - URIs de redirecionamento autorizados:
     - `http://127.0.0.1:3000/api/auth/callback` (app)
     - `http://127.0.0.1:53682/oauth2callback` (`npm run auth:login`)
   - Copie o ID e a chave secreta para `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.
5. **Chave de API** para o Picker (*Credenciais → Criar → Chave de API*):
   restrinja a **Google Picker API** e a referenciadores `http://127.0.0.1:3000/*`.
   Vai em `GOOGLE_PICKER_API_KEY`. Número do projeto (painel inicial) em
   `GOOGLE_PROJECT_NUMBER`.
6. `MONEY_SESSION_SECRET`: `openssl rand -base64 32`.

Ao hospedar: troque `MONEY_APP_URL` e acrescente a nova origem e o novo
redirect no cliente OAuth e na restrição da chave de API. Com `https://` o
cookie passa a ser `Secure`.

## Cada pessoa que usa (uma vez)

1. Entrar com Google; aceitar as permissões.
2. Ativar a **Google Apps Script API** em
   `https://script.google.com/home/usersettings` (o app mostra o link se faltar).
3. Criar planilha nova, ou escolher a existente no seletor.
4. Na planilha: menu **Money Manager → Instalar gatilho diário** → autorizar.

## Linha de comando

`npm run auth:login [-- --financas <ID>] [--investimentos <ID>]` faz o mesmo
login num servidor local temporário (porta 53682) e grava o refresh token e as
planilhas em `secrets/oauth-token.json`. Módulo sem flag mantém a planilha que
já estava lá; um ID solto (sem flag) é o de finanças, como antes.
`MONEY_SPREADSHEET_ID` e `INVESTMENTS_SPREADSHEET_ID` no `.env.local` sobrepõem
as escolhidas. Os MCPs (`money-manager` e `carteira`) usam essa mesma credencial.

O escopo é `drive.file`: os scripts só enxergam planilhas que o app criou ou que
foram escolhidas no Picker DELE. A planilha de investimentos de antes do login
com Google (criada à mão e compartilhada com a service account) precisa ser
escolhida uma vez no app — Investimentos → "Escolher do Drive".

## Pendências conhecidas

- **Fuso horário**: `resolveTimeZone()` usa o fuso do SERVIDOR. Em 127.0.0.1 é o
  seu; hospedado (UTC) a data "hoje" e o fuso da planilha nova sairiam errados.
  Precisa vir do navegador ou da planilha antes de hospedar.
- **Android**: o servidor já é multiusuário e sem estado. Um cliente Android
  pode usar as mesmas rotas `/api/*` (com o cookie ou um token equivalente) ou
  falar direto com o Google usando o login nativo. Fica para depois.
