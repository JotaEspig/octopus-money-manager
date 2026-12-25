import { describe, expect, it } from 'vitest'
import {
  DATA_SHEETS,
  TRANSACTIONS_SHEET,
  columnLetter,
  openColumn,
  ref,
  writableRange,
} from './schema'

describe('contrato das abas de dados', () => {
  it.each(DATA_SHEETS.map((s) => [s.title, s] as const))('%s: cabeçalhos e chaves únicos', (_, spec) => {
    const headers = spec.columns.map((c) => c.header)
    const keys = spec.columns.map((c) => c.key)
    expect(new Set(headers).size).toBe(headers.length)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it.each(DATA_SHEETS.map((s) => [s.title, s] as const))('%s: derivadas só depois das graváveis', (_, spec) => {
    spec.columns.forEach((c, i) => {
      if (i < spec.writableColumns) expect(c.arrayFormula, `${c.key} é gravável`).toBeUndefined()
      else expect(c.arrayFormula, `${c.key} é derivada`).toBeDefined()
    })
  })

  it('o cabeçalho de uma coluna derivada é o próprio texto que a fórmula escreve', () => {
    for (const spec of DATA_SHEETS)
      for (const c of spec.columns.filter((x) => x.arrayFormula))
        expect(c.arrayFormula).toContain(`{"${c.header}";`)
  })

  it('fórmulas usam intervalo aberto — nunca $A$1000', () => {
    for (const c of TRANSACTIONS_SHEET.columns)
      if (c.arrayFormula) expect(c.arrayFormula).not.toMatch(/\$\d{3,}/)
  })

  it('fórmulas apontam para as colunas certas pelo cabeçalho, não por posição fixa', () => {
    const id = openColumn(TRANSACTIONS_SHEET, 'id')
    const kind = openColumn(TRANSACTIONS_SHEET, 'kind')
    const signed = TRANSACTIONS_SHEET.columns.find((c) => c.key === 'signedAmount')?.arrayFormula
    expect(id).toBe('$A$2:$A')
    expect(signed).toContain(kind)
    expect(signed).toContain(openColumn(TRANSACTIONS_SHEET, 'amount'))
  })

  it('fórmulas só usam `;` como separador (dialeto pt_BR) e nada de TEXT(data;"yyyy-mm")', () => {
    for (const c of TRANSACTIONS_SHEET.columns)
      if (c.arrayFormula) {
        expect(c.arrayFormula).not.toMatch(/yyyy-mm/)
        expect(c.arrayFormula.replace(/"[^"]*"/g, '')).not.toMatch(/,/)
      }
  })

  it('columnLetter e writableRange', () => {
    expect([0, 25, 26, 27, 51, 52].map(columnLetter)).toEqual(['A', 'Z', 'AA', 'AB', 'AZ', 'BA'])
    expect(writableRange(TRANSACTIONS_SHEET)).toBe(`A:${columnLetter(TRANSACTIONS_SHEET.writableColumns - 1)}`)
  })

  it('ref cita o nome da aba quando tem espaço ou acento', () => {
    expect(ref('Config', 'A:C')).toBe('Config!A:C')
    expect(ref('👁️ Lançamentos', 'A:R')).toBe("'👁️ Lançamentos'!A:R")
  })
})
