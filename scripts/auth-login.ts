/**
 * Login com Google para os scripts de linha de comando.
 *
 *   npm run auth:login [-- <ID da planilha>]
 *
 * Abre o navegador, recebe o código num servidor local temporário e grava o
 * refresh token em secrets/oauth-token.json. Sem ID, mantém a planilha que já
 * estava escolhida.
 *
 * Com `drive.file`, o script só enxerga planilhas criadas pelo app ou
 * escolhidas no seletor DELE — então crie/escolha a planilha pelo app antes.
 */
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { SCOPES, oauthClient } from '@/sheets/auth'
import { CLI_PORT, CLI_REDIRECT_URI, CLI_TOKEN_PATH, readCliToken, writeCliToken } from '@/sheets/cli-auth'

const spreadsheetArg = process.argv[2]
const previous = existsSync(CLI_TOKEN_PATH) ? readCliToken() : null
const client = oauthClient(CLI_REDIRECT_URI)
const state = randomBytes(16).toString('base64url')
const url = client.generateAuthUrl({ access_type: 'offline', prompt: 'consent select_account', scope: SCOPES, state })

const code = await new Promise<string>((resolve, reject) => {
  const server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', CLI_REDIRECT_URI)
    if (u.pathname !== '/oauth2callback') {
      res.writeHead(404).end()
      return
    }
    const ok = u.searchParams.get('state') === state && u.searchParams.get('code')
    res.writeHead(ok ? 200 : 400, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end(ok ? 'Login concluído. Pode fechar esta aba.' : 'Login falhou. Veja o terminal.')
    server.close()
    if (ok) resolve(u.searchParams.get('code')!)
    else reject(new Error(`Login recusado: ${u.searchParams.get('error') ?? 'state inválido'}`))
  })
  server.listen(CLI_PORT, '127.0.0.1', () => {
    console.log(`Abrindo o navegador para entrar com Google. Se não abrir, acesse:\n\n${url}\n`)
    execFile(process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open', [url], () => undefined)
  })
})

const { tokens } = await client.getToken(code)
if (!tokens.refresh_token || !tokens.id_token) throw new Error('O Google não devolveu o refresh token. Rode de novo.')
const email = (await client.verifyIdToken({ idToken: tokens.id_token })).getPayload()?.email ?? '?'
const spreadsheetId = spreadsheetArg ?? previous?.spreadsheetId
writeCliToken({ refreshToken: tokens.refresh_token, email, ...(spreadsheetId ? { spreadsheetId } : {}) })
console.log(`Entrou como ${email}. Token gravado em ${CLI_TOKEN_PATH}.`)
console.log(spreadsheetId ? `Planilha dos scripts: ${spreadsheetId}` : 'Nenhuma planilha escolhida: rode de novo com o ID, ou defina MONEY_SPREADSHEET_ID.')
