import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import type { Account, Category } from '@/domain/types'
import { decodeTransaction } from '@/sheets/codec'
import { ACCOUNTS_SHEET, CATEGORIES_SHEET, RECURRENCES_SHEET, SHEET, TRANSACTIONS_SHEET } from '@/sheets/schema'

/**
 * O Code.gs é JavaScript puro que roda no Google. Aqui ele é carregado num
 * contexto isolado SEM as APIs do Google: só a lógica pura é exercitada. Nada
 * no topo do arquivo pode chamar SpreadsheetApp/Utilities, senão este load quebra.
 */
const source = readFileSync(resolve(import.meta.dirname, '../../apps-script/Code.gs'), 'utf8')

interface Gs {
  SHEETS: Record<string, string>
  COLUMNS: Record<string, string[]>
  addMonthsISO(iso: string, n: number): string
  isoToSerial(iso: string): number
  serialToISO(serial: number): string
  planOccurrences(next: string, end: string | null, today: string, cap: number): { dates: string[]; next: string; finished: boolean }
  rowHasContent(row: unknown[], key: string): boolean
  resolveEditedRows(rows: unknown[][], key: string, counts: Record<string, number>, now: string, newId: () => string): {
    rows: { id: unknown; stamp: unknown; source: unknown }[]
    changed: boolean
  }
  buildTransactionRow(rule: Record<string, unknown>, date: string, now: string): unknown[]
}

const gs = runInNewContext(
  `${source}\n;({ SHEETS, COLUMNS, addMonthsISO, isoToSerial, serialToISO, planOccurrences, rowHasContent, resolveEditedRows, buildTransactionRow })`,
) as Gs

describe('Code.gs espelha o contrato (schema.ts)', () => {
  it('nomes das abas', () => {
    expect(gs.SHEETS).toEqual({
      transactions: SHEET.transactions,
      accounts: SHEET.accounts,
      categories: SHEET.categories,
      recurrences: SHEET.recurrences,
      config: SHEET.config,
    })
  })

  it.each([
    ['transactions', TRANSACTIONS_SHEET],
    ['accounts', ACCOUNTS_SHEET],
    ['categories', CATEGORIES_SHEET],
    ['recurrences', RECURRENCES_SHEET],
  ] as const)('colunas gravaveis de %s na mesma ordem', (key, spec) => {
    expect([...gs.COLUMNS[key]!]).toEqual(spec.columns.slice(0, spec.writableColumns).map((c) => c.key))
  })
})

describe('datas', () => {
  it('serial do Sheets ida e volta (46089 = 2026-03-08)', () => {
    expect(gs.isoToSerial('2026-03-08')).toBe(46089)
    expect(gs.serialToISO(46089)).toBe('2026-03-08')
  })
  it('addMonthsISO não transborda e vira o ano', () => {
    expect(gs.addMonthsISO('2026-01-31', 1)).toBe('2026-02-28')
    expect(gs.addMonthsISO('2026-11-15', 3)).toBe('2027-02-15')
  })
})

describe('planOccurrences', () => {
  it('nada vencido ainda', () => {
    expect(gs.planOccurrences('2026-12-25', null, '2026-12-20', 36)).toMatchObject({ dates: [], next: '2026-12-25' })
  })
  it('vence hoje: gera uma e avança um mês', () => {
    expect(gs.planOccurrences('2026-12-20', null, '2026-12-20', 36)).toEqual({ dates: ['2026-12-20'], next: '2027-01-20', finished: false })
  })
  it('recupera meses perdidos (app/PC parado por 3 meses)', () => {
    const p = gs.planOccurrences('2026-09-10', null, '2026-12-20', 36)
    expect([...p.dates]).toEqual(['2026-09-10', '2026-10-10', '2026-11-10', '2026-12-10'])
    expect(p.next).toBe('2027-01-10')
  })
  it('dia 31 não deriva dentro da mesma execução', () => {
    const p = gs.planOccurrences('2026-01-31', null, '2026-05-31', 36)
    expect([...p.dates]).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31'])
  })
  it('para na data de término e marca como finalizada', () => {
    const p = gs.planOccurrences('2026-10-05', '2026-12-05', '2027-03-01', 36)
    expect([...p.dates]).toEqual(['2026-10-05', '2026-11-05', '2026-12-05'])
    expect(p.finished).toBe(true)
  })
  it('respeita o teto de segurança', () => {
    expect(gs.planOccurrences('2020-01-01', null, '2026-12-20', 5).dates).toHaveLength(5)
  })
})

describe('resolveEditedRows (onEdit)', () => {
  const NOW = '2026-12-20T12:00:00.000Z'
  const cols = gs.COLUMNS.transactions!
  const mk = (over: Record<string, unknown>) => cols.map((c) => (c in over ? over[c] : c === 'excludeFromReports' || c === 'deleted' ? false : ''))
  let n = 0
  const newId = () => `novo-${++n}`

  it('linha digitada sem ID ganha ID e carimbo', () => {
    const r = gs.resolveEditedRows([mk({ date: 46089, kind: 'Despesa', amount: 10 })], 'transactions', {}, NOW, newId)
    expect(r.changed).toBe(true)
    expect(r.rows[0]).toMatchObject({ id: expect.stringMatching(/^novo-/), stamp: NOW })
  })

  it('linha existente só recebe carimbo novo, mantém o ID', () => {
    const r = gs.resolveEditedRows([mk({ id: 'abc', amount: 5, updatedAt: 'antigo' })], 'transactions', { abc: 1 }, NOW, newId)
    expect(r.rows[0]).toMatchObject({ id: 'abc', stamp: NOW })
  })

  it('linha copiada e colada (ID repetido) ganha ID novo e perde a Origem', () => {
    const r = gs.resolveEditedRows([mk({ id: 'abc', amount: 5, sourceUids: 'u1 | u2' })], 'transactions', { abc: 2 }, NOW, newId)
    expect(r.rows[0]?.id).toMatch(/^novo-/)
    expect(r.rows[0]?.source).toBe('')
  })

  it('linha vazia ou só com FALSE de checkbox não ganha ID', () => {
    expect(gs.rowHasContent(mk({}), 'transactions')).toBe(false)
    const r = gs.resolveEditedRows([mk({})], 'transactions', {}, NOW, newId)
    expect(r.changed).toBe(false)
  })

  it('apagar o conteúdo de uma linha não gera ID nem carimbo', () => {
    const r = gs.resolveEditedRows([mk({ id: '', updatedAt: '' })], 'transactions', {}, NOW, newId)
    expect(r.changed).toBe(false)
  })

  it('contas e categorias não têm carimbo: só ID', () => {
    const row = gs.COLUMNS.accounts!.map((c) => (c === 'name' ? 'Nubank' : c === 'archived' ? false : ''))
    const r = gs.resolveEditedRows([row], 'accounts', {}, NOW, newId)
    expect(r.rows[0]).toMatchObject({ id: expect.stringMatching(/^novo-/), stamp: undefined })
  })
})

describe('buildTransactionRow: o app consegue ler o que o script gera', () => {
  const account = (id: string, name: string): Account => ({ id, name, kind: 'account', groupName: '', closingDay: null, dueDay: null, linkedAccountId: null, order: 0, currency: 'BRL' })
  const cat = (id: string, name: string, parentId: string | null): Category => ({ id, name, type: 'expense', parentId, order: 0 })
  const catalog = { accounts: [account('a1', 'Itaú')], categories: [cat('c1', 'Household', null), cat('c2', 'Subscription', 'c1')] }
  const rule = { id: '0ec00cec-a1a7-4777-a3ea-e732da3c956f', kind: 'Despesa', account: 'Itaú', toAccount: '', category: 'Household', subcategory: 'Subscription', amount: 12.9, description: 'spotify' }

  it('linha tem a largura certa e id determinístico <regra>_<data>_1', () => {
    const row = gs.buildTransactionRow(rule, '2026-12-20', '2026-12-20T03:00:00.000Z')
    expect(row).toHaveLength(gs.COLUMNS.transactions!.length)
    expect(row[0]).toBe(`${rule.id}_2026-12-20_1`)
    expect(row[0]).toBe(gs.buildTransactionRow(rule, '2026-12-20', 'outro-carimbo')[0]) // idempotente
  })

  it('o codec do app decodifica a linha sem erro e reconhece a recorrência', () => {
    const row = gs.buildTransactionRow(rule, '2026-12-20', '2026-12-20T03:00:00.000Z')
    const d = decodeTransaction(row, catalog)
    expect(d.errors).toEqual([])
    expect(d.value).toMatchObject({ kind: 'expense', date: '2026-12-20', accountId: 'a1', categoryId: 'c2', amountCents: 12_90, recurrenceId: rule.id })
  })
})
