import { describe, expect, it } from 'vitest'
import { TRANSACTIONS_SHEET, columnIndex, columnLetter } from './schema'
import { BAL, DASH, DEFAULT_ROW_HEIGHT, FAT, FLOW, balanceExpr, buildViews, netWorthExpr, sumTx } from './views'

const views = buildViews({ month: null, card: null })
const view = (title: string) => views.find((v) => v.title === title)

/** Texto fora de aspas — onde a pontuação do dialeto realmente importa. */
const outsideQuotes = (f: string) => f.replace(/"[^"]*"/g, '""')
const excludeCol = `$${columnLetter(columnIndex(TRANSACTIONS_SHEET, 'excludeFromReports'))}$2`

describe('fórmulas das abas de apresentação', () => {
  const all = views.flatMap((v) => v.grid.formulas.map((f) => [v.title, f] as const))

  it('há fórmulas em todas as abas', () => {
    for (const v of views) expect(v.grid.formulas.length, v.title).toBeGreaterThan(0)
  })

  it('parênteses e aspas balanceados em toda fórmula', () => {
    for (const [t, f] of all) {
      const stripped = f.replace(/"[^"]*"/g, '')
      expect(stripped.split('(').length, `${t}: ${f}`).toBe(stripped.split(')').length)
      expect((f.match(/"/g) ?? []).length % 2, `${t}: ${f}`).toBe(0)
    }
  })

  it('só `;` como separador: nenhuma vírgula fora de texto (dialeto pt_BR)', () => {
    for (const [t, f] of all) expect(outsideQuotes(f), t).not.toMatch(/,/)
  })

  it('nenhum decimal literal (0.5 viraria 0,5) nem TEXT de data (código muda com o locale)', () => {
    for (const [t, f] of all) {
      expect(outsideQuotes(f), t).not.toMatch(/\d\.\d/)
      expect(f, t).not.toMatch(/TEXT\([^)]*;"(yyyy|aaaa|dd|mm)/i)
    }
  })

  it('intervalos de dados são sempre abertos — nunca fechados em número de linha', () => {
    for (const [t, f] of all) expect(f, t).not.toMatch(/Lançamentos'![^;)]*\$\d{3,}/)
  })

  it('booleano em critério usa "<>"&TRUE, nunca o texto "<>TRUE" (que em pt_BR não casa)', () => {
    for (const [t, f] of all) expect(f, t).not.toContain('"<>TRUE"')
  })

  it('nomes de aba com espaço ou acento vêm entre aspas simples', () => {
    for (const [t, f] of all) {
      expect(f, t).not.toMatch(/(^|[^'])Fluxo mensal!/)
      expect(f, t).not.toMatch(/(^|[^'])Por categoria!/)
      expect(f, t).not.toMatch(/(^|[^'])👁️ Lançamentos!/)
    }
  })
})

describe('gráficos e áreas congeladas', () => {
  it('REGRESSÃO: nenhum gráfico ancorado dentro de linhas congeladas (cobria as tabelas do Painel)', () => {
    for (const v of views)
      for (const c of v.charts) expect(c.anchor.row, `${v.title}: "${c.title}"`).toBeGreaterThan(v.frozenRows)
  })

  it('gráficos do Painel começam à direita das tabelas (colunas A..D + espaçador)', () => {
    const dash = view('Painel')
    for (const c of dash?.charts ?? []) expect(c.anchor.col).toBeGreaterThanOrEqual(6)
    expect(dash?.widths.slice(0, 5)).toEqual([250, 140, 130, 130, 24])
    // Colunas dos gráficos com largura FIXA: sem isso a posição em pixels não é previsível.
    expect(dash?.widths.slice(5)).toEqual(Array(DASH.chartColumns).fill(DASH.chartColumnWidth))
  })

  it('REGRESSÃO: gráficos não se sobrepõem entre si nem cobrem colunas de dados (geometria em pixels)', () => {
    const box = (v: (typeof views)[number], c: (typeof views)[number]['charts'][number]) => {
      const colWidth = (i: number) => v.widths[i] ?? 100 // largura padrão do Sheets
      const x = Array.from({ length: c.anchor.col - 1 }, (_, i) => colWidth(i)).reduce((a, b) => a + b, 0) + (c.anchor.offsetX ?? 0)
      const y = (c.anchor.row - 1) * DEFAULT_ROW_HEIGHT + (c.anchor.offsetY ?? 0)
      return { x, y, right: x + c.width, bottom: y + c.height }
    }
    for (const v of views) {
      const boxes = v.charts.map((c) => ({ title: c.title, ...box(v, c) }))
      // Margem de 10px: o título grande (fonte 16) pode deixar a linha 1 um pouco mais alta.
      boxes.forEach((a, i) =>
        boxes.slice(i + 1).forEach((b) => {
          const apart = a.right + 10 <= b.x || b.right + 10 <= a.x || a.bottom + 10 <= b.y || b.bottom + 10 <= a.y
          expect(apart, `${v.title}: "${a.title}" x "${b.title}"`).toBe(true)
        }),
      )
      // Nenhum gráfico começa antes do fim das colunas com conteúdo (o resto da grade).
      const dataColumns = v.grid.toRows()[0]?.length ?? 0
      const dataRight = Array.from({ length: dataColumns }, (_, i) => v.widths[i] ?? 100).reduce((a, b) => a + b, 0)
      for (const b of boxes) expect(b.x, `${v.title}: "${b.title}" cobre dados`).toBeGreaterThanOrEqual(dataRight)
    }
  })

  it('os gráficos do Painel usam âncoras próprias, sem deslocamento (o Sheets limita o offset à célula)', () => {
    for (const c of view('Painel')?.charts ?? []) {
      expect(c.anchor.offsetX ?? 0).toBe(0)
      expect(c.anchor.offsetY ?? 0).toBe(0)
    }
  })

  it('toda fonte de gráfico de série inclui o cabeçalho (é dele que vem o nome da legenda)', () => {
    for (const c of view('Painel')?.charts ?? []) {
      if (c.type === 'PIE') continue
      for (const s of c.series) expect(s.rect.r0).toBe(FLOW.headerRow)
    }
  })
})

describe('sumTx', () => {
  it('sempre ignora excluídos; "fora dos relatórios" só quando pedido', () => {
    const base = sumTx({ kind: 'Despesa' })
    expect(base).toContain('"<>"&TRUE')
    expect(base).not.toContain(excludeCol)
    expect(sumTx({ kind: 'Despesa', reportable: true })).toContain(excludeCol)
  })

  it('saldo não filtra "fora dos relatórios" (aquilo não altera saldo)', () => {
    expect(balanceExpr('$A7', 'TODAY()')).not.toContain(excludeCol)
    expect(netWorthExpr()).not.toContain(excludeCol)
  })

  it('saldo: receita + ajuste − despesa − transferência saída + transferência entrada', () => {
    const f = balanceExpr('$A7')
    expect(f.match(/SUMIFS/g)).toHaveLength(5)
    expect(f).toContain('-ROUND(SUMIFS(')
    expect(f).toMatch(/^ROUND\(.*;2\)$/) // arredonda: ruído de ponto flutuante quebra `pago >= total`
    expect(f).not.toContain('+-')
  })
})

describe('layout', () => {
  it('Fluxo: 24 linhas (17 para trás, o corrente, 6 à frente)', () => {
    expect(FLOW.rows).toBe(24)
    expect(FLOW.currentRow).toBe(FLOW.firstRow + 17)
  })

  it('Saldos: a lista de contas é um único FILTER derramado na primeira linha', () => {
    const rows = view('Saldos')?.grid.toRows() ?? []
    expect(String(rows[BAL.firstRow - 1]?.[0])).toMatch(/^=IFERROR\(FILTER\(/)
    expect(rows[BAL.firstRow]?.[0]).toBe('') // linhas seguintes vazias: o FILTER ocupa
  })

  it('QUERY da aba de categorias usa as MESMAS letras de coluna do schema', () => {
    const rows = view('Por categoria')?.grid.toRows() ?? []
    const q = String(rows[4]?.[0])
    const L = (k: string) => columnLetter(columnIndex(TRANSACTIONS_SHEET, k))
    expect(q).toContain(`where ${L('kind')} = 'Despesa'`)
    expect(q).toContain(`select ${L('category')}, sum(${L('amount')})`)
    expect(q).toContain(`${L('excludeFromReports')} is null or ${L('excludeFromReports')} = false`)
  })

  it('o mês do Painel é preservado; sem escolha, usa fórmula do mês corrente', () => {
    const kept = buildViews({ month: 46357, card: null }).find((x) => x.title === 'Painel')?.grid.toRows() ?? []
    expect(kept[2]?.[1]).toBe(46357)
    expect(String(view('Painel')?.grid.toRows()[2]?.[1])).toMatch(/^=DATE\(YEAR\(TODAY\(\)\)/)
  })
})

describe('Faturas: janela das faturas mais recentes', () => {
  const at = (rows: ReturnType<typeof buildViews>[number], r: number, c: number) => String(rows.grid.toRows()[r - 1]?.[c - 1])
  const faturas = (n?: number) => buildViews({ month: null, card: null }, n ? { statementRows: n } : {}).find((x) => x.title === 'Faturas')!

  it('a 1ª linha é o MAIS RECENTE entre a primeira fatura e (última − 59 meses)', () => {
    const first = at(faturas(), FAT.firstRow, 1)
    expect(first).toMatch(/^=IF\(\$D\$3="";"";MAX\(/)
    expect(first).toContain('EDATE($H$3;-59)')
  })

  it('o tamanho da janela é parametrizável (6 → EDATE(…;-5)) e limita o número de linhas', () => {
    const v = faturas(6)
    expect(at(v, FAT.firstRow, 1)).toContain('EDATE($H$3;-5)')
    expect(at(v, FAT.firstRow + 5, 1)).toMatch(/^=IF\(/) // 6ª linha tem fórmula
    expect(at(v, FAT.firstRow + 6, 1)).toBe('') // 7ª não existe
  })

  it('a SEMENTE guarda o que veio antes da janela e alimenta o abatimento da 1ª linha', () => {
    const v = faturas()
    expect(at(v, 4, 9)).toContain('MAX(0;') // despesas − estornos antes do fechamento anterior à 1ª linha, nunca negativo
    expect(at(v, FAT.firstRow, 1 + FAT.col.cumulative)).toContain('N($I$4)') // 1ª linha soma a semente
    expect(at(v, FAT.firstRow + 1, 1 + FAT.col.cumulative)).toContain(`N(I${FAT.firstRow})`) // as demais, a linha de cima
  })

  it('avisa na tela que só as mais recentes aparecem (e que nada se perde)', () => {
    expect(at(faturas(), 1, 4)).toMatch(/60 faturas mais recentes.*continuam na base/)
  })
})

describe('Faturas com seletor de cartão', () => {
  const faturas = () => view('Faturas')
  const S = FAT.summary

  it('B1 é a célula de entrada: lista suspensa + destaque, e o padrão é o primeiro cartão da lista', () => {
    const f = faturas()
    expect(f?.inputs).toContainEqual({ r0: 1, r1: 1, c0: 2, c1: 2 })
    expect(f?.validations.some((v) => v.rect.r0 === 1 && v.rect.c0 === 2)).toBe(true)
    expect(String(f?.grid.toRows()[0]?.[1])).toMatch(/^=IFERROR\(INDEX\(\$L\$6:\$L\$13;1\);""\)$/)
  })

  it('o cartão escolhido é preservado como texto', () => {
    const f = buildViews({ month: null, card: 'PicPay' }).find((x) => x.title === 'Faturas')
    expect(f?.grid.toRows()[0]?.[1]).toBe('PicPay')
  })

  it('todo o bloco lê o cartão de $B$1 — nenhum nome de cartão fixo na aba', () => {
    const f = faturas()
    const formulas = f?.grid.formulas.filter((x) => x.includes('$B$1')) ?? []
    // Só a coluna Total (uma por linha de fatura) e os auxiliares leem o seletor; o resto deriva dela.
    expect(formulas.length).toBeGreaterThanOrEqual(FAT.rows)
    for (const x of f?.grid.formulas ?? []) expect(x).not.toMatch(/Cartão de crédito 💳/)
  })

  it('a lista de cartões vem de Contas por FILTER (cartão novo aparece sem reinstalar)', () => {
    const rows = faturas()?.grid.toRows() ?? []
    const list = String(rows[S.firstRow - 1]?.[S.firstCol - 1])
    expect(list).toMatch(/^=IFERROR\(ARRAY_CONSTRAIN\(FILTER\(/)
    expect(list).toContain('Cartão de crédito')
    expect(list).toContain(`;${S.rows};1)`)
  })

  it('o resumo tem uma linha de fórmulas por cartão possível e não colide com o bloco (A..I)', () => {
    const rows = faturas()?.grid.toRows() ?? []
    expect(S.firstCol).toBeGreaterThan(1 + FAT.col.cumulative + 1)
    for (let r = S.firstRow; r < S.firstRow + S.rows; r++) {
      expect(String(rows[r - 1]?.[S.firstCol - 1 + S.col.closedUnpaid])).toMatch(/^=IF\(\$L\d+="";""/)
    }
  })

  it('Painel: uma linha por cartão possível, todas lendo o resumo de Faturas', () => {
    const rows = view('Painel')?.grid.toRows() ?? []
    for (let i = 0; i < S.rows; i++) {
      const name = String(rows[DASH.cardsFirstRow - 1 + i]?.[0])
      expect(name).toContain('Faturas!')
      expect(name).toContain(`$L$${S.firstRow + i}`)
    }
  })

  it('Painel: a tabela de cartões cabe antes do fim da grade das colunas A..D', () => {
    expect(DASH.cardsFirstRow + S.rows - 1).toBeLessThan(40)
  })
})
