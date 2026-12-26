/**
 * Login com Google para os scripts de linha de comando.
 *
 *   npm run auth:login [-- --financas <ID>] [--investimentos <ID>]
 *
 * Abre o navegador, recebe o código num servidor local temporário e grava o
 * refresh token em secrets/oauth-token.json. Módulo sem ID mantém a planilha
 * que já estava escolhida. Um ID solto (sem flag) é o de finanças, como antes.
 *
 * Com `drive.file`, o script só enxerga planilhas criadas pelo app ou
 * escolhidas no seletor DELE — então crie/escolha a planilha pelo app antes.
 */
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { SHEETS_SCOPES as SCOPES, oauthClient } from '@/sheets/auth'
import { MODULES, MODULE_LABELS, type Spreadsheets } from '@/lib/modules'
import { CLI_PORT, CLI_REDIRECT_URI, CLI_TOKEN_PATH, LOGIN_FLAG, SPREADSHEET_ENV, readCliToken, writeCliToken } from '@/sheets/cli-auth'

const args = process.argv.slice(2)
const chosen: Spreadsheets = {}
for (const module of MODULES) {
  const i = args.indexOf(LOGIN_FLAG[module])
  if (i >= 0 && args[i + 1]) chosen[module] = args[i + 1]
}
if (args[0] && !args[0].startsWith('--')) chosen.finance ??= args[0]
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
const spreadsheets: Spreadsheets = { ...previous?.spreadsheets, ...chosen }
writeCliToken({ refreshToken: tokens.refresh_token, email, spreadsheets })
console.log(`Entrou como ${email}. Token gravado em ${CLI_TOKEN_PATH}.`)
for (const module of MODULES) {
  const id = spreadsheets[module]
  console.log(
    id
      ? `Planilha de ${MODULE_LABELS[module]}: ${id}`
      : `Planilha de ${MODULE_LABELS[module]}: nenhuma (rode de novo com ${LOGIN_FLAG[module]} <ID>, ou defina ${SPREADSHEET_ENV[module]}).`,
  )
}
