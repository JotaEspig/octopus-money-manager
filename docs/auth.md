# Login com Google e o Google Drive opcional

Quem usa o app só **entra com Google**. Os dados ficam no banco do app
(`docs/data.md`); o Google Drive é **opcional**, para backup.

## Como funciona

```
navegador ─► /api/auth/login ─► Google (consentimento: openid email) ─► /api/auth/callback
                                                                        │ troca code → tokens
                                                                        └► cookie mm_session (cifrado)
navegador ─► /api/* ─► currentUser/withData: cookie → sub do Google ─► banco (escopo do usuário)
```

- **Sessão** (`src/server/session.ts`): cookie `httpOnly`, AES-256-GCM com
  `MONEY_SESSION_SECRET`, contendo refresh token, e-mail e o `sub` do Google
  (a identidade no banco). Cookie antigo sem `sub` é completado na primeira
  requisição (`googleIdentity`, pelo endpoint de dados do usuário do OpenID).
  Trocar o segredo derruba todas as sessões.
- **Por requisição** (`src/server/request.ts`): `currentUser()` devolve banco e
  usuário e, na primeira requisição do dia, roda a recuperação
  (`ensureCaughtUp`). `withData` abre o escopo (`AsyncLocalStorage`) para
  `commands.ts` e `getData`.
- **Erros que viram tela**: sem sessão → 401 `needs: login` (tela de login).
  Refresh token revogado também vira 401.

## Escopos

| Quando | Escopo | Para quê | Classe |
|---|---|---|---|
| Login (sempre) | `openid email` | Quem é a pessoa | básico |
| "Conectar Google Drive" (opcional) | `drive.file` | Criar e ler só os backups que o app criar | não sensível |

Nenhum escopo é sensível: o app pode ficar **"Em produção"** sem a tela de
"app não verificado". (Em "Teste", o Google expira a autorização em 7 dias.)

### Conectar o Google Drive

`/api/drive/connect` pede `drive.file` por **autorização incremental**
(`include_granted_scopes`) e volta pelo MESMO callback do login — o `state`
começa com `drive.` e o callback desvia para `connectDriveCallback`. O refresh
token que volta é guardado CIFRADO em `drive_backup.refresh_token_enc`; é ele
que permite o backup semanal sem ninguém no app. Desconectar apaga a linha (a
autorização no Google não é revogada: é a mesma concessão do login).

## Configurar no Google Cloud (uma vez, quem desenvolve)

1. **APIs**: ative a **Google Drive API** (para o backup).
2. **Tela de consentimento** (*Google Auth Platform*): tipo **Externo**; em
   *Acesso a dados*, `openid`, `email` e `.../auth/drive.file`; **Publicar app**.
3. **Cliente OAuth** tipo **Aplicativo da Web**, com os redirecionamentos:
   - `http://127.0.0.1:3000/api/auth/callback` (app — login e Drive)
   - `http://127.0.0.1:53682/oauth2callback` (`npm run auth:login`)
   ID e segredo em `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.
4. `MONEY_SESSION_SECRET`: `openssl rand -base64 32`.

Ao hospedar: troque `MONEY_APP_URL` e acrescente o redirect novo no cliente
OAuth. Com `https://` o cookie passa a ser `Secure`.

## Linha de comando

`npm run auth:login` faz o mesmo login num servidor local temporário (porta
53682) e grava o refresh token em `secrets/oauth-token.json`. Hoje só o
`npm run ui:snapshot` usa (monta a sessão do app para tirar screenshots). Os
MCPs não precisam: abrem o banco local direto.

## Pendências conhecidas

- **Fuso horário**: o "hoje" usa o fuso de `users.time_zone` (padrão São
  Paulo); falta a pessoa poder escolher.
- **Android / hospedar**: o servidor é multiusuário; hospedado, o banco passa a
  ser remoto (libSQL/Turso, `OCTOPUS_DB_URL`) e passa a guardar dado de
  terceiros — rever segurança e backup antes.
