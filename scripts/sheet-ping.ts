/** Confere que o login dos scripts enxerga a planilha. Não escreve nada. */
import { call } from '@/sheets/client'
import { cliContext } from '@/sheets/cli-auth'

const ctx = cliContext()
const res = await call(() =>
  ctx.api.spreadsheets.get({
    spreadsheetId: ctx.spreadsheetId,
    fields: 'properties(title,locale,timeZone),sheets(properties(sheetId,title,gridProperties))',
  }),
)
console.log(`Planilha: "${res.data.properties?.title}" · locale ${res.data.properties?.locale} · fuso ${res.data.properties?.timeZone}`)
for (const s of res.data.sheets ?? []) {
  const p = s.properties
  console.log(`  aba "${p?.title}" (id ${p?.sheetId}) ${p?.gridProperties?.rowCount}x${p?.gridProperties?.columnCount}`)
}
