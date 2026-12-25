/**
 * Exporta UMA aba como PDF (inclui gráficos), para conferir o visual sem abrir o navegador.
 *
 *   npm run sheet:snapshot -- <título da aba> <arquivo.pdf>
 *
 * Converta em imagem com: pdftoppm -png -r 70 arquivo.pdf prefixo
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { google } from 'googleapis'
import { loadEnv } from '@/lib/env'
import { call, createContext } from '@/sheets/client'

const [title, out, range] = process.argv.slice(2)
if (!title || !out) {
  console.error('Uso: npm run sheet:snapshot -- <título da aba> <arquivo.pdf> [intervalo, ex.: A1:R35]')
  process.exit(1)
}

const env = loadEnv()
const ctx = createContext()
const meta = await call(() => ctx.api.spreadsheets.get({ spreadsheetId: ctx.spreadsheetId, fields: 'sheets(properties(sheetId,title))' }))
const gid = meta.data.sheets?.find((s) => s.properties?.title === title)?.properties?.sheetId
if (gid === undefined || gid === null) throw new Error(`Aba "${title}" não encontrada`)

const key = JSON.parse(readFileSync(env.serviceAccountPath, 'utf8')) as { client_email: string; private_key: string }
const auth = new google.auth.JWT({ email: key.client_email, key: key.private_key, scopes: ['https://www.googleapis.com/auth/drive.readonly'] })
const { token } = await auth.getAccessToken()

const params = new URLSearchParams({
  format: 'pdf',
  gid: String(gid),
  size: 'A3',
  portrait: 'false',
  scale: '4', // ajustar à página (1=normal, 2=largura, 3=altura, 4=página)
  gridlines: 'false',
  sheetnames: 'false',
  printtitle: 'false',
  pagenum: 'UNDEFINED',
  top_margin: '0.2',
  bottom_margin: '0.2',
  left_margin: '0.2',
  right_margin: '0.2',
})
// Sem intervalo o PDF só pega a área com dados e corta gráficos que ficam à direita.
if (range) params.set('range', range)
const res = await fetch(`https://docs.google.com/spreadsheets/d/${env.spreadsheetId}/export?${params}`, {
  headers: { Authorization: `Bearer ${token}` },
})
if (!res.ok) throw new Error(`Exportação falhou: HTTP ${res.status}`)
writeFileSync(out, Buffer.from(await res.arrayBuffer()))
console.log(`"${title}" exportada para ${out}`)
