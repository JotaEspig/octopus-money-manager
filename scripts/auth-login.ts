/**
 * Login com Google para a linha de comando: `npm run auth:login`.
 *
 * Abre o navegador, recebe o código num servidor local temporário e grava o
 * refresh token em secrets/oauth-token.json. Serve ao `npm run ui:snapshot`,
 * que monta a sessão do app a partir dele. Os MCPs não precisam disto.
 */
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { CLI_PORT, CLI_REDIRECT_URI, CLI_TOKEN_PATH, writeCliToken } from '@/auth/cli'
import { SCOPES, oauthClient } from '@/auth/google'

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
const payload = (await client.verifyIdToken({ idToken: tokens.id_token })).getPayload()
writeCliToken({ refreshToken: tokens.refresh_token, email: payload?.email ?? '?', ...(payload?.sub ? { sub: payload.sub } : {}) })
console.log(`Entrou como ${payload?.email ?? '?'}. Token gravado em ${CLI_TOKEN_PATH}.`)
