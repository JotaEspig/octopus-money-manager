import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readMmbak, type MmbakBackup } from './mmbak'

/** Banco sintético com as MESMAS tabelas/colunas que o importador consulta. */
const SCHEMA = `
CREATE TABLE CURRENCY (uid TEXT, ISO TEXT, IS_MAIN_CURRENCY INTEGER);
CREATE TABLE ASSETGROUP (uid TEXT, ACC_GROUP_NAME TEXT, TYPE INTEGER);
CREATE TABLE ASSETS (ID INTEGER PRIMARY KEY, uid TEXT, NIC_NAME TEXT, ORDERSEQ INTEGER, groupUid TEXT,
  CARD_DAY_FIN TEXT, CARD_DAY_PAY TEXT, cardAssetUid TEXT, currencyUid TEXT);
CREATE TABLE ZCATEGORY (ID INTEGER PRIMARY KEY, uid TEXT, NAME TEXT, TYPE INTEGER, pUid TEXT, ORDERSEQ INTEGER, C_IS_DEL INTEGER);
CREATE TABLE TAG (uid TEXT, name TEXT, isDel INTEGER);
CREATE TABLE TX_TAG (txUid TEXT, tagUid TEXT, isDel INTEGER);
CREATE TABLE INOUTCOME (AID INTEGER PRIMARY KEY, uid TEXT, assetUid TEXT, toAssetUid TEXT, ctgUid TEXT, DO_TYPE TEXT,
  ZMONEY TEXT, ZDATE TEXT, ZCONTENT TEXT, txUidTrans TEXT, CARD_DIVIDE_MONTH_STR TEXT, cardDivideUid TEXT, IS_DEL INTEGER);
CREATE TABLE REPEATTRANSACTION (uid TEXT, IS_DEL INTEGER, DO_TYPE INTEGER, REPEAT_TYPE INTEGER, assetUid TEXT,
  toAssetUid TEXT, ctgUid TEXT, AMOUNT_SUB REAL, MEMO TEXT, PAYEE TEXT, NEXT_DATE INTEGER, END_DATE INTEGER);
CREATE TABLE ZETC (dataTypeKey TEXT, ZDATA TEXT);
`

// 2026-03-08 12:00 em São Paulo (15:00Z) e 2026-03-09 02:00Z = dia 8 às 23:00 em São Paulo.
const MS = (iso: string) => Date.parse(iso)

let dir: string
let backup: MmbakBackup

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'mmbak-'))
  const path = join(dir, 'test.mmbak')
  const db = new DatabaseSync(path)
  db.exec(SCHEMA)
  const run = (sql: string, ...params: (string | number | null)[]) => db.prepare(sql).run(...params)

  run("INSERT INTO CURRENCY VALUES ('BRL_BRL','BRL',1)")
  for (const [uid, name, type] of [['1', 'Accounts', 1], ['2', 'Card', 2], ['3', 'Debit Card', 3]] as const)
    run('INSERT INTO ASSETGROUP VALUES (?,?,?)', uid, name, type)
  run("INSERT INTO ASSETS (uid,NIC_NAME,ORDERSEQ,groupUid,CARD_DAY_FIN,CARD_DAY_PAY,cardAssetUid,currencyUid) VALUES ('bank','Itaú',1,'1','1','1','','')")
  run("INSERT INTO ASSETS (uid,NIC_NAME,ORDERSEQ,groupUid,CARD_DAY_FIN,CARD_DAY_PAY,cardAssetUid,currencyUid) VALUES ('card','Cartão',2,'2','9','15','','BRL_BRL')")
  run("INSERT INTO ZCATEGORY (uid,NAME,TYPE,pUid,ORDERSEQ,C_IS_DEL) VALUES ('food','Food',1,'0',1,0)")
  run("INSERT INTO ZCATEGORY (uid,NAME,TYPE,pUid,ORDERSEQ,C_IS_DEL) VALUES ('lunch','Lunch',1,'food',2,0)")
  run("INSERT INTO ZCATEGORY (uid,NAME,TYPE,pUid,ORDERSEQ,C_IS_DEL) VALUES ('sal','Salary',0,'0',3,0)")
  run("INSERT INTO ZCATEGORY (uid,NAME,TYPE,pUid,ORDERSEQ,C_IS_DEL) VALUES ('gone','Apagada em uso',1,'0',4,1)")
  run("INSERT INTO ZCATEGORY (uid,NAME,TYPE,pUid,ORDERSEQ,C_IS_DEL) VALUES ('unused','Apagada sem uso',1,'0',5,1)")
  run("INSERT INTO TAG VALUES ('tg','viagem',0)")
  run("INSERT INTO TX_TAG VALUES ('e1','tg',0)")

  const tx = (uid: string, asset: string, to: string, ctg: string, type: string, money: string, ms: number, memo = '', trans = '', divide = '', divUid = '', del = 0) =>
    run(
      'INSERT INTO INOUTCOME (uid,assetUid,toAssetUid,ctgUid,DO_TYPE,ZMONEY,ZDATE,ZCONTENT,txUidTrans,CARD_DIVIDE_MONTH_STR,cardDivideUid,IS_DEL) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      uid, asset, to, ctg, type, money, String(ms), memo, trans, divide, divUid, del,
    )
  tx('adj', 'bank', '', '-4', '0', '18.27', MS('2026-01-01T15:00:00Z'), 'Difference')
  tx('sal1', 'bank', '', 'sal', '0', '3300.00', MS('2026-02-05T15:00:00Z'))
  tx('e1', 'card', '', 'lunch', '1', '25.90', MS('2026-03-09T02:00:00Z'), 'almoço') // dia 8 à noite no Brasil
  tx('p1', 'card', '', 'food', '1', '100.00', MS('2026-03-01T15:00:00Z'), 'Voo', '', '(1/2)', 'grp')
  tx('p2', 'card', '', 'food', '1', '100.00', MS('2026-04-01T15:00:00Z'), 'Voo', '', '(2/2)', 'grp')
  tx('rec', 'bank', '', 'food', '1', '12.90', MS('2026-03-02T15:00:00Z'), '', '', '', '')
  tx('11111111-2222-3333-4444-555555555555_2026-03-02_1', 'bank', '', 'food', '1', '12.90', MS('2026-03-02T15:00:00Z'))
  tx('t3', 'bank', 'card', '', '3', '150.00', MS('2026-03-13T15:00:00Z'), 'Payment', 'link1')
  tx('t4', 'card', 'bank', '', '4', '150.00', MS('2026-03-13T15:00:00Z'), 'Payment', 'link1')
  tx('orphan', 'bank', 'card', '', '3', '9.00', MS('2026-03-14T15:00:00Z'), '', 'link2')
  tx('deleted', 'bank', '', 'food', '1', '999.00', MS('2026-03-15T15:00:00Z'), '', '', '', '', 1)
  tx('ghost', 'nope', '', 'food', '1', '1.00', MS('2026-03-16T15:00:00Z'))
  tx('weird', 'bank', '', 'food', '7', '1.00', MS('2026-03-17T15:00:00Z'))
  tx('uses-gone', 'bank', '', 'gone', '1', '5.00', MS('2026-03-18T15:00:00Z'))

  run("INSERT INTO REPEATTRANSACTION VALUES ('rule1',0,1,1,'bank','','food',12.9,'','spotify',1798858800000,0)")
  run("INSERT INTO ZETC VALUES ('start_day','1')")
  run("INSERT INTO ZETC VALUES ('','ignorada')")
  db.close()

  backup = readMmbak(path)
})

afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('readMmbak', () => {
  it('mapeia contas por grupo e só dá fechamento/vencimento a cartão de crédito', () => {
    const bank = backup.accounts.find((a) => a.id === 'bank')
    const card = backup.accounts.find((a) => a.id === 'card')
    expect(bank).toMatchObject({ kind: 'account', closingDay: null, dueDay: null, currency: 'BRL' })
    expect(card).toMatchObject({ kind: 'credit_card', closingDay: 9, dueDay: 15 })
  })

  it('categorias com hierarquia e tipo', () => {
    expect(backup.categories.find((c) => c.id === 'lunch')).toMatchObject({ parentId: 'food', type: 'expense' })
    expect(backup.categories.find((c) => c.id === 'sal')).toMatchObject({ parentId: null, type: 'income' })
  })

  it('categoria excluída é mantida só se ainda tem lançamento (sem aviso)', () => {
    const ids = backup.categories.map((c) => c.id)
    expect(ids).toContain('gone')
    expect(ids).not.toContain('unused')
    expect(backup.transactions.find((t) => t.id === 'uses-gone')?.categoryId).toBe('gone')
    expect(backup.warnings.some((w) => w.includes('uses-gone'))).toBe(false)
  })

  it('ctg -4 vira ajuste (não receita), com sinal', () => {
    const adj = backup.transactions.find((t) => t.id === 'adj')
    expect(adj).toMatchObject({ kind: 'adjustment', amountCents: 18_27, categoryId: null })
  })

  it('converte a data para o fuso do usuário (compra às 23h no Brasil fica no mesmo dia)', () => {
    expect(backup.transactions.find((t) => t.id === 'e1')?.date).toBe('2026-03-08')
  })

  it('funde as duas linhas de uma transferência em uma', () => {
    const transfers = backup.transactions.filter((t) => t.kind === 'transfer' && t.sourceUids.length === 2)
    expect(transfers).toHaveLength(1)
    expect(transfers[0]).toMatchObject({ accountId: 'bank', toAccountId: 'card', amountCents: 150_00 })
    expect(transfers[0]?.sourceUids.sort()).toEqual(['t3', 't4'])
  })

  it('transferência órfã é importada mas avisa', () => {
    expect(backup.transactions.some((t) => t.id === 'orphan')).toBe(true)
    expect(backup.warnings.some((w) => w.includes('orphan'))).toBe(true)
  })

  it('lê parcelas (n/N + grupo) e recorrência pelo padrão do uid', () => {
    expect(backup.transactions.find((t) => t.id === 'p2')?.installment).toEqual({ groupId: 'grp', number: 2, total: 2 })
    const rec = backup.transactions.find((t) => t.id.startsWith('11111111'))
    expect(rec?.recurrenceId).toBe('11111111-2222-3333-4444-555555555555')
  })

  it('tags vêm do vínculo TX_TAG', () => {
    expect(backup.transactions.find((t) => t.id === 'e1')?.tags).toEqual(['viagem'])
  })

  it('ignora excluídos, conta inexistente e tipo desconhecido — avisando', () => {
    const ids = backup.transactions.map((t) => t.id)
    expect(ids).not.toContain('deleted')
    expect(ids).not.toContain('ghost')
    expect(ids).not.toContain('weird')
    expect(backup.warnings.some((w) => w.includes('ghost'))).toBe(true)
    expect(backup.warnings.some((w) => w.includes('DO_TYPE'))).toBe(true)
  })

  it('recorrências e configurações', () => {
    expect(backup.recurrences).toHaveLength(1)
    expect(backup.recurrences[0]).toMatchObject({ frequency: 'monthly', amountCents: 12_90, description: 'spotify' })
    expect(backup.settings).toEqual({ start_day: '1' })
  })

  it('abre em somente leitura: o backup original não muda', () => {
    expect(() => readMmbak(join(dir, 'nao-existe.mmbak'))).toThrow()
  })
})
