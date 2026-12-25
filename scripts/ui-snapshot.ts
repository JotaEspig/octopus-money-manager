/**
 * Tira screenshots do app (com o dev server rodando) para conferir o visual sem
 * abrir o navegador. Usa o Firefox do sistema via puppeteer-core.
 *
 *   npm run ui:snapshot -- <saida.png> [rota] [--width 1440] [--height 900] [--dark]
 *       [--click "texto do botão"] [--full] [--wait "texto a esperar"]
 *       [--select "rótulo do select=texto da opção"]
 *
 * Entra sozinho: monta o cookie de sessão com o login dos scripts
 * (`npm run auth:login`, secrets/oauth-token.json) e o MONEY_SESSION_SECRET.
 *
 * Ex.: npm run ui:snapshot -- /tmp/lanc.png /
 *      npm run ui:snapshot -- /tmp/form.png / --click "Novo lançamento"
 */
import { existsSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
import { loadEnv } from '@/lib/env'
import { SESSION_COOKIE, sealSession } from '@/server/session'
import { CLI_TOKEN_PATH, readCliToken } from '@/sheets/cli-auth'

const args = process.argv.slice(2)
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}
const positional = args.filter((a, i) => !a.startsWith('--') && !(args[i - 1]?.startsWith('--') && !['--dark', '--full'].includes(args[i - 1] ?? '')))
const [out, route = '/'] = positional
if (!out) {
  console.error('Uso: npm run ui:snapshot -- <saida.png> [rota] [--click "texto"] [--width 430] [--dark]')
  process.exit(1)
}

const width = Number(flag('width') ?? 1440)
const height = Number(flag('height') ?? 900)
const browser = await puppeteer.launch({ browser: 'firefox', executablePath: process.env.FIREFOX_PATH ?? '/usr/sbin/firefox', headless: true })
try {
  const page = await browser.newPage()
  await page.setViewport({ width, height, deviceScaleFactor: 1 })
  if (args.includes('--dark')) await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }])
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  if (existsSync(CLI_TOKEN_PATH)) {
    const token = readCliToken()
    const value = sealSession(
      { refreshToken: token.refreshToken, email: token.email, ...(token.spreadsheetId ? { spreadsheetId: token.spreadsheetId } : {}) },
      loadEnv().sessionSecret,
    )
    await browser.setCookie({ name: SESSION_COOKIE, value, domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax' })
  }

  await page.goto(`http://127.0.0.1:3000${route}`, { waitUntil: 'networkidle0', timeout: 60_000 })
  // Espera os dados da planilha chegarem (a tela mostra "Lendo a planilha…" até lá).
  await page.waitForFunction(() => !document.body.innerText.includes('Lendo a planilha'), { timeout: 60_000 })

  const waitFor = flag('wait')
  if (waitFor) await page.waitForFunction((t) => document.body.innerText.includes(t), { timeout: 20_000 }, waitFor)

  const select = flag('select')
  if (select) {
    const [label, option] = select.split('=') as [string, string]
    const ok = await page.evaluate(
      (l, o) => {
        const el = document.querySelector<HTMLSelectElement>(`select[aria-label="${l}"]`)
        const opt = el && [...el.options].find((x) => x.text.trim().startsWith(o))
        if (!el || !opt) return false
        // React só percebe a mudança pelo setter nativo + evento.
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, opt.value)
        el.dispatchEvent(new Event('change', { bubbles: true }))
        return true
      },
      label,
      option,
    )
    if (!ok) throw new Error(`Select "${label}" ou opção "${option}" não encontrado`)
    await new Promise((r) => setTimeout(r, 600))
  }

  const click = flag('click')
  if (click) {
    const handle = await page.evaluateHandle((text) => {
      const all = [...document.querySelectorAll('button, a, summary')] as HTMLElement[]
      return all.find((el) => (el.innerText || el.getAttribute('aria-label') || '').trim().startsWith(text)) ?? null
    }, click)
    const el = handle.asElement() as import('puppeteer-core').ElementHandle<HTMLElement> | null
    if (!el) throw new Error(`Elemento "${click}" não encontrado`)
    await el.click()
    await new Promise((r) => setTimeout(r, 600))
  }

  await page.screenshot({ path: out, fullPage: args.includes('--full') })
  console.log(`Screenshot: ${out}${errors.length ? `\nErros no console:\n- ${errors.slice(0, 5).join('\n- ')}` : ''}`)
} finally {
  await browser.close()
}
