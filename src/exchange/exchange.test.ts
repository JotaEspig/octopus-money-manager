import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { FinanceData as SheetData } from '@/db/finance'
import { fromExchange, toExchange } from './convert'
import { exchangeJsonSchema, type ExchangeInput } from './format'
import { ExchangeValidationError, parseExchange, validateExchange, type Existing } from './validate'

const DOCS = join(process.cwd(), 'docs')
const example = JSON.parse(readFileSync(join(DOCS, 'exchange.example.json'), 'utf8')) as ExchangeInput
const empty: Existing = { accounts: [], categories: [] }

const base = (patch: Partial<ExchangeInput> = {}): ExchangeInput => ({
  format: 'octopus-money-manager',
  version: 1,
  accounts: [
    { id: 'a1', name: 'Banco', kind: 'account' },
    { id: 'a2', name: 'Carteira', kind: 'cash' },
  ],
  categories: [{ id: 'c1', name: 'Comida', type: 'expense' }],
  ...patch,
})

const problems = (input: ExchangeInput, existing: Existing = empty) => validateExchange(parseExchange(input), existing)

describe('formato de troca JSON', () => {
  it('o exemplo da documentação é válido', () => {
    expect(problems(example)).toEqual([])
  })

  it('defaults preenchem o que é opcional', () => {
    const doc = parseExchange(base())
    expect(doc.accounts[0]).toMatchObject({ groupName: '', closingDay: null, linkedAccountId: null, order: 0, currency: 'BRL', archived: false })
    expect(doc.transactions).toEqual([])
  })

  it('erros de forma apontam o caminho', () => {
    const bad = base({ transactions: [{ id: 't', kind: 'expense', date: '2026-02-30', accountId: 'a1', amountCents: 1.5 }] })
    try {
      parseExchange(bad)
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(ExchangeValidationError)
      const p = (e as ExchangeValidationError).problems.join('\n')
      expect(p).toContain('transactions[0].date')
      expect(p).toContain('transactions[0].amountCents')
    }
  })

  it('recusa campo desconhecido, versão errada e ID que viraria fórmula', () => {
    expect(() => parseExchange({ ...base(), extra: 1 })).toThrow(ExchangeValidationError)
    expect(() => parseExchange({ ...base(), version: 2 })).toThrow(ExchangeValidationError)
    expect(() => parseExchange(base({ accounts: [{ id: '=HACK()', name: 'X', kind: 'cash' }] }))).toThrow(ExchangeValidationError)
  })

  it('câmbio: entre moedas exige toAmountCents; na mesma moeda e em recorrência, não', () => {
    const accounts = [
      { id: 'a1', name: 'Banco', kind: 'account' as const },
      { id: 'u1', name: 'Corretora', kind: 'investment' as const, currency: 'USD' },
    ]
    const ok = problems(base({ accounts, transactions: [{ id: 't1', kind: 'transfer', date: '2026-01-01', accountId: 'a1', toAccountId: 'u1', amountCents: 510000, toAmountCents: 100000 }] }))
    expect(ok).toEqual([])
    const all = problems(
      base({
        accounts,
        transactions: [
          { id: 't1', kind: 'transfer', date: '2026-01-01', accountId: 'a1', toAccountId: 'u1', amountCents: 510000 },
          { id: 't2', kind: 'income', date: '2026-01-01', accountId: 'a1', amountCents: 100, toAmountCents: 100 },
        ],
        recurrences: [{ id: 'r1', kind: 'transfer', frequency: 'monthly', accountId: 'a1', toAccountId: 'u1', amountCents: 100, nextDate: '2026-02-01' }],
      }),
    ).join('\n')
    expect(all).toContain('precisa de toAmountCents')
    expect(all).toContain('toAmountCents só vale em câmbio')
    expect(all).toContain('recorrência não pode ser câmbio')
  })

  it('coerência: referências, tipos e unicidade', () => {
    const p = problems(
      base({
        accounts: [
          { id: 'a1', name: 'Banco', kind: 'account' },
          { id: 'a1', name: 'banco', kind: 'cash' },
          { id: 'cc', name: 'Cartão', kind: 'credit_card' },
        ],
        categories: [
          { id: 'c1', name: 'Comida', type: 'expense' },
          { id: 'c2', name: 'Salário', type: 'income', parentId: 'c1' },
        ],
        transactions: [
          { id: 't1', kind: 'transfer', date: '2026-01-01', accountId: 'a1', amountCents: 100 },
          { id: 't2', kind: 'income', date: '2026-01-01', accountId: 'a1', categoryId: 'c1', amountCents: 100 },
          { id: 't3', kind: 'expense', date: '2026-01-01', accountId: 'nao-existe', amountCents: -5 },
        ],
      }),
    )
    const all = p.join('\n')
    expect(all).toContain('ID "a1" repetido')
    expect(all).toContain('cartão de crédito precisa de closingDay e dueDay')
    expect(all).toContain('é de outro tipo')
    expect(all).toContain('transfer precisa de toAccountId')
    expect(all).toContain('é de expense, não de income')
    expect(all).toContain('accountId "nao-existe" não existe')
    expect(all).toContain('deve ser positivo')
  })

  it('subcategoria de subcategoria é recusada (só dois níveis)', () => {
    const p = problems(
      base({
        categories: [
          { id: 'c1', name: 'A', type: 'expense' },
          { id: 'c2', name: 'B', type: 'expense', parentId: 'c1' },
          { id: 'c3', name: 'C', type: 'expense', parentId: 'c2' },
        ],
      }),
    )
    expect(p.join('\n')).toContain('já é subcategoria')
  })

  it('referência pode apontar para o que já está no app; nome igual com outro ID é recusado', () => {
    const existing: Existing = { accounts: [{ id: 'old', name: 'Banco', kind: 'account' as const, groupName: '', closingDay: null, dueDay: null, linkedAccountId: null, order: 0, currency: 'BRL' }], categories: [] }
    const ok = problems(
      { format: 'octopus-money-manager', version: 1, transactions: [{ id: 't', kind: 'adjustment', date: '2026-01-01', accountId: 'old', amountCents: -10 }] },
      existing,
    )
    expect(ok).toEqual([])
    expect(problems(base(), existing).join('\n')).toContain('já existe a conta "Banco"')
  })

  it('exportar e reimportar preserva tudo, inclusive arquivamento', () => {
    const doc = parseExchange(example)
    const src = fromExchange(doc)
    const data: SheetData = {
      ...src,
      fx: {},
      archivedAccountIds: new Set(['carteira']),
      archivedCategoryIds: new Set(),
      inactiveRecurrenceIds: new Set(['aluguel']),
      stamps: new Map(),
      issues: [],
    }
    const exported = toExchange(data, new Date('2026-02-01T12:00:00Z'))
    const again = parseExchange(JSON.parse(JSON.stringify(exported)))
    expect(validateExchange(again, empty)).toEqual([])
    expect(again.accounts.find((a) => a.id === 'carteira')?.archived).toBe(true)
    expect(again.recurrences[0]?.active).toBe(false)
    expect(fromExchange(again).transactions).toEqual(src.transactions)
  })

  it('docs/octopus-money-manager.schema.json está em dia com o código', () => {
    const path = join(DOCS, 'octopus-money-manager.schema.json')
    const current = JSON.stringify(exchangeJsonSchema(), null, 2) + '\n'
    if (process.env.UPDATE_SCHEMA) writeFileSync(path, current)
    expect(readFileSync(path, 'utf8'), 'Rode UPDATE_SCHEMA=1 npx vitest run src/exchange').toBe(current)
  })
})
