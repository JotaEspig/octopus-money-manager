import { accountBalances } from '@/domain/balances'
import { cardStatements, cardSummary } from '@/domain/card'
import type { Account, Transaction } from '@/domain/types'
import { addMonths, localDate } from '@/lib/dates'
import { call, readValues, type SheetsContext } from './client'
import { parseSheetDate } from './codec'
import type { SheetData } from './repositories'
import { ACCOUNT_KIND_LABEL, SHEET, columnLetter, ref } from './schema'
import { BAL, CATV, DASH, FAT, FLOW } from './views'

/**
 * Confere cada número das abas de apresentação contra o DOMÍNIO — que é a
 * fonte da verdade. As fórmulas da planilha espelham `src/domain/`; se uma
 * divergir (arredondamento, critério de data, regra de fatura), aparece aqui.
 *
 * Atenção: a verificação das faturas TROCA o cartão do seletor de `Faturas`
 * para percorrer todos, e restaura a escolha original no fim.
 */

export interface ViewCheck {
  label: string
  ok: boolean
  detail?: string
}

const cents = (v: unknown): number | null => (typeof v === 'number' ? Math.round(v * 100) : null)
const brl = (c: number | null) => (c === null ? '—' : (c / 100).toFixed(2))
const firstOfMonth = (iso: string) => `${iso.slice(0, 7)}-01`

/** Último dia do mês de uma data `AAAA-MM-DD`. */
function lastDayOf(iso: string): string {
  const next = addMonths(firstOfMonth(iso), 1)
  return new Date(Date.parse(`${next}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
}

const reportable = (t: Transaction) => !t.excludeFromReports

function monthTotals(txs: readonly Transaction[], month: string) {
  let income = 0
  let expense = 0
  for (const t of txs) {
    if (!reportable(t) || t.date.slice(0, 7) !== month) continue
    if (t.kind === 'income') income += t.amountCents
    if (t.kind === 'expense') expense += t.amountCents
  }
  return { income, expense }
}

/** O que o resumo de cartões deve mostrar — calculado pelo domínio (`cardSummary`). */
function cardSummaryExpected(card: Account, txs: readonly Transaction[], today: string) {
  const s = cardSummary(card, txs, today)
  return { closedOn: s.closedOn, dueOn: s.dueOn, closedUnpaid: s.closedUnpaidCents, inProgress: s.inProgressCents }
}

async function readInput(ctx: SheetsContext, range: string): Promise<unknown> {
  const res = await call(() =>
    ctx.api.spreadsheets.values.get({ spreadsheetId: ctx.spreadsheetId, range, valueRenderOption: 'FORMULA' }),
  )
  return res.data.values?.[0]?.[0] ?? ''
}

async function writeInput(ctx: SheetsContext, range: string, value: unknown): Promise<void> {
  await call(() =>
    ctx.api.spreadsheets.values.update({
      spreadsheetId: ctx.spreadsheetId,
      range,
      valueInputOption: 'USER_ENTERED',
      requestBody: { values: [[value as string | number]] },
    }),
  )
}

export async function verifyViews(ctx: SheetsContext, data: SheetData, options: { statementRows?: number } = {}): Promise<ViewCheck[]> {
  const out: ViewCheck[] = []
  const add = (label: string, ok: boolean, detail?: string) => out.push({ label, ok, ...(detail ? { detail } : {}) })
  const today = localDate(Date.now())
  const txs = data.transactions

  // --- erros de fórmula em qualquer aba ------------------------------------------
  for (const title of [SHEET.dashboard, SHEET.flow, SHEET.categoryReport, SHEET.balances, SHEET.statements]) {
    const rows = await readValues(ctx, ref(title, 'A1:AF120'))
    const errors = rows.flatMap((r, i) => r.map((c, j) => (typeof c === 'string' && /^(#|Err)/.test(c) ? `L${i + 1}C${j + 1}=${c}` : null)).filter(Boolean))
    add(`${title}: nenhuma célula com erro de fórmula`, errors.length === 0, errors.slice(0, 5).join(' '))
  }

  // --- Fluxo mensal ----------------------------------------------------------------
  {
    const rows = await readValues(ctx, ref(SHEET.flow, `A${FLOW.firstRow}:G${FLOW.lastRow}`))
    const current = firstOfMonth(today)
    const bad: string[] = []
    for (let i = 0; i < FLOW.rows; i++) {
      const month = addMonths(current, i - FLOW.monthsBack)
      const row = rows[i] ?? []
      const { income, expense } = monthTotals(txs, month.slice(0, 7))
      const eom = lastDayOf(month)
      const upTo = txs.filter((t) => t.date <= eom)
      const worth = upTo.length === 0 ? null : upTo.reduce((s, t) => s + (t.kind === 'income' || t.kind === 'adjustment' ? t.amountCents : t.kind === 'expense' ? -t.amountCents : 0), 0)
      const got = { month: parseSheetDate(row[0]), income: cents(row[1]), expense: cents(row[2]), worth: row[5] === '' || row[5] === undefined ? null : cents(row[5]) }
      if (got.month !== month || got.income !== income || got.expense !== expense || got.worth !== worth) {
        bad.push(`${month}: planilha ${brl(got.income)}/${brl(got.expense)}/${brl(got.worth)} vs domínio ${brl(income)}/${brl(expense)}/${brl(worth)}`)
      }
    }
    add(`Fluxo mensal: ${FLOW.rows} meses (receita, despesa, patrimônio) iguais ao domínio`, bad.length === 0, bad.slice(0, 4).join(' | '))
  }

  // --- Saldos ------------------------------------------------------------------------
  const active = data.accounts.filter((a) => !data.archivedAccountIds.has(a.id))
  const now = accountBalances(data.accounts, txs, today)
  const all = accountBalances(data.accounts, txs)
  {
    const rows = await readValues(ctx, ref(SHEET.balances, `A${BAL.firstRow}:D${BAL.lastRow}`))
    const listed = rows.filter((r) => r[0] !== undefined && r[0] !== '')
    const bad: string[] = []
    active.forEach((a, i) => {
      const r = listed[i] ?? []
      const exp = { name: a.name, kind: ACCOUNT_KIND_LABEL[a.kind], today: now.get(a.id) ?? 0, all: all.get(a.id) ?? 0 }
      if (r[0] !== exp.name || r[1] !== exp.kind || cents(r[2]) !== exp.today || cents(r[3]) !== exp.all) {
        bad.push(`${a.name}: planilha ${JSON.stringify(r)} vs ${brl(exp.today)}/${brl(exp.all)}`)
      }
    })
    add(`Saldos: ${active.length} contas (ordem, tipo, saldo hoje e futuro) iguais ao domínio`, bad.length === 0 && listed.length === active.length, bad.slice(0, 3).join(' | ') || `listadas ${listed.length}`)

    const summary = await readValues(ctx, ref(SHEET.balances, 'A3:D4'))
    const worth = active.reduce((s, a) => s + (now.get(a.id) ?? 0), 0)
    add('Saldos: patrimônio líquido igual ao domínio', cents(summary[0]?.[1]) === worth, `${brl(cents(summary[0]?.[1]))} vs ${brl(worth)}`)
    add('Saldos: diferença vs. lançamentos é zero (nenhuma conta arquivada com saldo)', cents(summary[1]?.[3]) === 0, `diferença ${brl(cents(summary[1]?.[3]))}`)
  }

  // --- Painel ------------------------------------------------------------------------
  const dash = await readValues(ctx, ref(SHEET.dashboard, 'A1:D32'))
  // B3 do Painel: o mês analisado (DASH.monthCell).
  const month = parseSheetDate(dash[2]?.[1])?.slice(0, 7) ?? ''
  {
    const { income, expense } = monthTotals(txs, month)
    const R = DASH.rows
    const val = (row: number) => dash[row - 1]?.[1]
    add(`Painel (${month}): receitas e despesas iguais ao domínio`, cents(val(R.income)) === income && cents(val(R.expense)) === expense, `${brl(cents(val(R.income)))}/${brl(cents(val(R.expense)))} vs ${brl(income)}/${brl(expense)}`)
    add('Painel: resultado do mês', cents(val(R.result)) === income - expense, `${brl(cents(val(R.result)))} vs ${brl(income - expense)}`)
    const worth = active.reduce((s, a) => s + (now.get(a.id) ?? 0), 0)
    add('Painel: patrimônio líquido', cents(val(R.netWorth)) === worth, `${brl(cents(val(R.netWorth)))} vs ${brl(worth)}`)
    const debt = active.filter((a) => a.kind === 'credit_card').reduce((s, a) => s - (now.get(a.id) ?? 0), 0)
    add('Painel: dívida em cartões', cents(val(R.cardDebt)) === debt, `${brl(cents(val(R.cardDebt)))} vs ${brl(debt)}`)
    const savings = income === 0 ? '' : (income - expense) / income
    const gotSavings = val(R.savings)
    add('Painel: taxa de poupança', savings === '' ? gotSavings === '' : typeof gotSavings === 'number' && Math.abs(gotSavings - savings) < 1e-9, `${String(gotSavings)} vs ${String(savings)}`)
  }

  // --- Por categoria ------------------------------------------------------------------
  {
    const byName = new Map<string, number>()
    const catById = new Map(data.categories.map((c) => [c.id, c]))
    for (const t of txs) {
      if (t.kind !== 'expense' || !reportable(t) || t.date.slice(0, 7) !== month || !t.categoryId) continue
      const c = catById.get(t.categoryId)
      const top = c?.parentId ? catById.get(c.parentId) : c
      if (top) byName.set(top.name, (byName.get(top.name) ?? 0) + t.amountCents)
    }
    const rows = (await readValues(ctx, ref(SHEET.categoryReport, `A${CATV.firstRow}:B${CATV.firstRow + 150}`))).filter((r) => r[0] !== undefined && r[0] !== '')
    const sheet = new Map(rows.map((r) => [String(r[0]), cents(r[1])]))
    const diffs = [...byName].filter(([n, c]) => sheet.get(n) !== c).map(([n, c]) => `${n}: ${brl(sheet.get(n) ?? null)} vs ${brl(c)}`)
    const values = rows.map((r) => Number(r[1]))
    const sorted = values.every((v, i) => i === 0 || (values[i - 1] ?? 0) >= v)
    add(`Por categoria (${month}): ${byName.size} categorias de despesa iguais ao domínio`, diffs.length === 0 && sheet.size === byName.size, diffs.slice(0, 3).join(' | ') || `listadas ${sheet.size}`)
    add('Por categoria: ordenadas da maior para a menor despesa', sorted)
  }

  // --- Faturas: resumo de todos os cartões + bloco de cada cartão ------------------------
  {
    const cards = active.filter((a) => a.kind === 'credit_card' && a.closingDay !== null && a.dueDay !== null)
    const S = FAT.summary
    const lastCol = columnLetter(S.firstCol + S.col.inProgress - 1)
    const firstCol = columnLetter(S.firstCol - 1)
    const sheetRows = (await readValues(ctx, ref(SHEET.statements, `${firstCol}${S.firstRow}:${lastCol}${S.firstRow + S.rows - 1}`))).filter((r) => r[0] !== undefined && r[0] !== '')
    const bad: string[] = []
    cards.forEach((card, i) => {
      const r = sheetRows[i] ?? []
      const e = cardSummaryExpected(card, txs, today)
      const got = {
        name: r[S.col.name],
        closing: r[S.col.closing],
        due: r[S.col.due],
        closedOn: parseSheetDate(r[S.col.lastClosing]),
        dueOn: parseSheetDate(r[S.col.dueOfLast]),
        closedUnpaid: cents(r[S.col.closedUnpaid]),
        inProgress: cents(r[S.col.inProgress]),
      }
      if (got.name !== card.name || got.closing !== card.closingDay || got.due !== card.dueDay || got.closedOn !== e.closedOn || got.dueOn !== e.dueOn || got.closedUnpaid !== e.closedUnpaid || got.inProgress !== e.inProgress) {
        bad.push(`${card.name.trim()}: planilha ${JSON.stringify(got)} vs ${e.closedOn}/${e.dueOn}/${brl(e.closedUnpaid)}/${brl(e.inProgress)}`)
      }
    })
    add(`Faturas: resumo de ${cards.length} cartões (último fechamento, vencimento, fechada a pagar, em andamento) igual ao domínio`, bad.length === 0 && sheetRows.length === cards.length, bad.slice(0, 2).join(' | ') || `listados ${sheetRows.length}`)

    // Painel: a tabela de cartões lê do resumo.
    const first = DASH.cardsFirstRow - 1
    const dashBad: string[] = []
    cards.forEach((card, i) => {
      const r = dash[first + i] ?? []
      const e = cardSummaryExpected(card, txs, today)
      const dueOk = e.closedUnpaid === 0 ? r[2] === '—' : parseSheetDate(r[2]) === e.dueOn
      if (r[0] !== card.name || cents(r[1]) !== e.closedUnpaid || !dueOk || cents(r[3]) !== e.inProgress) {
        dashBad.push(`${card.name.trim()}: ${JSON.stringify(r)}`)
      }
    })
    add('Painel: tabela de cartões igual ao domínio', dashBad.length === 0, dashBad.slice(0, 2).join(' | '))

    // Bloco do cartão escolhido: percorre cada cartão com uso e restaura a escolha.
    const selector = ref(SHEET.statements, FAT.selector)
    const original = await readInput(ctx, selector)
    const STATUS = { paid: 'Paga', partial: 'Parcial', open: 'Aberta' } as const
    try {
      for (const card of cards) {
        const all = cardStatements(card, txs)
        // A tela mostra só as `windowRows` faturas mais recentes; as mais antigas saem da janela (os dados continuam na base).
        const windowRows = options.statementRows ?? FAT.rows
        const lastId = all[all.length - 1]?.id
        const windowStart = lastId ? addMonths(`${lastId}-01`, -(windowRows - 1)).slice(0, 7) : ''
        const expected = all.filter((s) => s.totalCents !== 0 && s.id >= windowStart)
        if (expected.length === 0) continue // cartão sem uso: nada a comparar
        await writeInput(ctx, selector, card.name)
        const lastRow = FAT.firstRow + windowRows - 1
        const rows = await readValues(ctx, ref(SHEET.statements, `A1:I${lastRow}`))
        const byId = new Map(
          rows.slice(FAT.firstRow - 1, lastRow).map((r) => {
            const id = parseSheetDate(r[FAT.col.month])?.slice(0, 7) ?? ''
            return [id, { id, closes: parseSheetDate(r[FAT.col.closes]), due: parseSheetDate(r[FAT.col.due]), total: cents(r[FAT.col.total]), paid: cents(r[FAT.col.paid]), status: r[FAT.col.status] }] as const
          }),
        )
        const wrong = expected
          .filter((s) => {
            const r = byId.get(s.id)
            return !r || r.total !== s.totalCents || r.paid !== s.paidCents || r.closes !== s.closesOn || r.due !== s.dueOn || r.status !== STATUS[s.status]
          })
          .map((s) => `${s.id}: planilha ${JSON.stringify(byId.get(s.id))} vs ${brl(s.totalCents)}/${brl(s.paidCents)}/${s.status}`)
        add(`Faturas — ${card.name.trim()}: ${expected.length} faturas (fechamento, vencimento, total, pago, situação) iguais ao domínio`, wrong.length === 0, wrong.slice(0, 2).join(' | '))
      }
    } finally {
      await writeInput(ctx, selector, original)
    }
  }
  return out
}
