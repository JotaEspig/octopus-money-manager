import { DatabaseSync } from 'node:sqlite'
import { DEFAULT_TIME_ZONE, localDate } from '@/lib/dates'
import { toCents } from '@/lib/money'
import type {
  Account,
  AccountKind,
  Category,
  Recurrence,
  Transaction,
} from '@/domain/types'

/**
 * Leitor do backup `.mmbak` do Money Manager (Realbyte) — é um SQLite comum.
 * Abre somente leitura e devolve o modelo do domínio, sem tocar em planilha.
 *
 * Mapa do formato (validado contra um backup real, user_version 19):
 *
 *   INOUTCOME.DO_TYPE   0 receita · 1 despesa · 3 transferência (saída) · 4 transferência (entrada)
 *   transferência       DUAS linhas ligadas por `txUidTrans` → fundidas em UMA
 *   ctgUid '-4'         ajuste de saldo ("Difference"), não é renda
 *   CARD_DIVIDE_MONTH_STR  "(n/N)" + `cardDivideUid` comum → parcela n de N
 *   uid `<regra>_<data>_<n>`  lançamento gerado por REPEATTRANSACTION
 *   ZMONEY/ZDATE        texto; data é epoch em ms
 */

const ADJUSTMENT_CATEGORY = '-4'

const GROUP_KIND: Record<number, AccountKind> = {
  1: 'account',
  2: 'credit_card',
  3: 'debit_card',
  4: 'savings',
  5: 'loan',
  6: 'prepaid',
  7: 'other',
  8: 'investment',
  9: 'overdraft',
  10: 'insurance',
  11: 'cash',
}

export interface MmbakBackup {
  accounts: Account[]
  categories: Category[]
  transactions: Transaction[]
  recurrences: Recurrence[]
  /** Chaves de ZETC (ex.: `start_day`, `carry_over`). */
  settings: Record<string, string>
  /** Tudo que o importador não soube mapear — nunca é descartado em silêncio. */
  warnings: string[]
}

type Row = Record<string, unknown>

const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v))
const num = (v: unknown): number => Number(v ?? 0)

export function readMmbak(path: string, timeZone = DEFAULT_TIME_ZONE): MmbakBackup {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    return parse(db, timeZone)
  } finally {
    db.close()
  }
}

function all(db: DatabaseSync, sql: string): Row[] {
  return db.prepare(sql).all() as Row[]
}

function parse(db: DatabaseSync, timeZone: string): MmbakBackup {
  const warnings: string[] = []

  // --- moeda principal ---------------------------------------------------
  const currencies = all(db, 'SELECT uid, ISO, IS_MAIN_CURRENCY FROM CURRENCY')
  const mainIso = str(currencies.find((c) => num(c.IS_MAIN_CURRENCY) === 1)?.ISO) || 'BRL'
  const isoByUid = new Map(currencies.map((c) => [str(c.uid), str(c.ISO)]))

  // --- contas ------------------------------------------------------------
  const groups = new Map(
    all(db, 'SELECT uid, ACC_GROUP_NAME, TYPE FROM ASSETGROUP').map((g) => [
      str(g.uid),
      { name: str(g.ACC_GROUP_NAME), type: num(g.TYPE) },
    ]),
  )

  const accounts: Account[] = all(
    db,
    `SELECT uid, NIC_NAME, ORDERSEQ, groupUid, CARD_DAY_FIN, CARD_DAY_PAY, cardAssetUid, currencyUid
       FROM ASSETS ORDER BY ORDERSEQ, ID`,
  ).map((a) => {
    const group = groups.get(str(a.groupUid))
    if (!group) warnings.push(`Conta "${str(a.NIC_NAME)}" sem grupo conhecido (${str(a.groupUid)})`)
    const kind = GROUP_KIND[group?.type ?? 7] ?? 'other'
    const isCredit = kind === 'credit_card'
    return {
      id: str(a.uid),
      name: str(a.NIC_NAME).trim(),
      kind,
      groupName: group?.name ?? '',
      closingDay: isCredit ? num(a.CARD_DAY_FIN) : null,
      dueDay: isCredit ? num(a.CARD_DAY_PAY) : null,
      linkedAccountId: str(a.cardAssetUid) || null,
      order: num(a.ORDERSEQ),
      currency: isoByUid.get(str(a.currencyUid)) || mainIso,
    }
  })
  const accountIds = new Set(accounts.map((a) => a.id))

  // --- categorias --------------------------------------------------------
  // Categoria excluída no app continua existindo no banco e pode ainda ter
  // lançamentos: carrega TODAS e, no fim, descarta só as excluídas sem uso.
  const allCategories = all(
    db,
    'SELECT uid, NAME, TYPE, pUid, ORDERSEQ, C_IS_DEL FROM ZCATEGORY ORDER BY ORDERSEQ, ID',
  )
  const deletedCategoryIds = new Set(allCategories.filter((c) => num(c.C_IS_DEL) !== 0).map((c) => str(c.uid)))
  const categories: Category[] = allCategories.map((c) => ({
    id: str(c.uid),
    name: str(c.NAME).trim(),
    type: num(c.TYPE) === 0 ? ('income' as const) : ('expense' as const),
    parentId: str(c.pUid) && str(c.pUid) !== '0' ? str(c.pUid) : null,
    order: num(c.ORDERSEQ),
  }))
  const categoryIds = new Set(categories.map((c) => c.id))

  // --- tags --------------------------------------------------------------
  const tagName = new Map(
    all(db, 'SELECT uid, name FROM TAG WHERE isDel = 0 OR isDel IS NULL').map((t) => [str(t.uid), str(t.name)]),
  )
  const tagsByTx = new Map<string, string[]>()
  for (const l of all(db, 'SELECT txUid, tagUid FROM TX_TAG WHERE isDel = 0 OR isDel IS NULL')) {
    const name = tagName.get(str(l.tagUid))
    if (name) tagsByTx.set(str(l.txUid), [...(tagsByTx.get(str(l.txUid)) ?? []), name])
  }

  // --- lançamentos -------------------------------------------------------
  const rows = all(
    db,
    `SELECT uid, assetUid, toAssetUid, ctgUid, DO_TYPE, ZMONEY, ZDATE, ZCONTENT,
            txUidTrans, CARD_DIVIDE_MONTH_STR, cardDivideUid
       FROM INOUTCOME WHERE IS_DEL = 0 OR IS_DEL IS NULL ORDER BY ZDATE, AID`,
  )

  const transactions: Transaction[] = []
  const seenTransfers = new Set<string>()
  const transferHalves = new Map<string, Row[]>()
  for (const r of rows) {
    const link = str(r.txUidTrans)
    if (link) transferHalves.set(link, [...(transferHalves.get(link) ?? []), r])
  }

  for (const r of rows) {
    const doType = str(r.DO_TYPE)
    const uid = str(r.uid)
    const accountId = str(r.assetUid)
    if (!accountIds.has(accountId)) {
      warnings.push(`Lançamento ${uid} ignorado: conta ${accountId} não existe`)
      continue
    }
    const base = {
      date: localDate(num(r.ZDATE), timeZone),
      description: str(r.ZCONTENT).trim(),
      tags: tagsByTx.get(uid) ?? [],
      excludeFromReports: false,
      sourceUids: [uid],
    }
    const installment = parseInstallment(str(r.CARD_DIVIDE_MONTH_STR), str(r.cardDivideUid))
    const recurrenceId = parseRecurrenceId(uid)
    const cents = toCents(str(r.ZMONEY))

    if (doType === '3' || doType === '4') {
      const link = str(r.txUidTrans)
      if (link && seenTransfers.has(link)) continue // a outra metade já virou o lançamento
      seenTransfers.add(link)
      const halves = link ? (transferHalves.get(link) ?? [r]) : [r]
      if (halves.length !== 2) warnings.push(`Transferência ${uid} sem a outra metade (${halves.length} linha)`)
      // A metade de SAÍDA (3) tem origem em `assetUid`; se só existir a de entrada, inverte.
      const out = halves.find((h) => str(h.DO_TYPE) === '3')
      const from = out ? str(out.assetUid) : str(r.toAssetUid)
      const to = out ? str(out.toAssetUid) : str(r.assetUid)
      if (!accountIds.has(from) || !accountIds.has(to)) {
        warnings.push(`Transferência ${uid} ignorada: conta inexistente`)
        continue
      }
      transactions.push({
        ...base,
        id: str((out ?? r).uid),
        kind: 'transfer',
        accountId: from,
        toAccountId: to,
        categoryId: null,
        amountCents: cents,
        installment: null,
        recurrenceId: null,
        sourceUids: halves.map((h) => str(h.uid)),
      })
      continue
    }

    if (doType !== '0' && doType !== '1') {
      warnings.push(`Lançamento ${uid} com DO_TYPE desconhecido "${doType}" ignorado`)
      continue
    }

    const ctg = str(r.ctgUid)
    if (ctg === ADJUSTMENT_CATEGORY) {
      transactions.push({
        ...base,
        id: uid,
        kind: 'adjustment',
        accountId,
        toAccountId: null,
        categoryId: null,
        amountCents: doType === '0' ? cents : -cents,
        installment: null,
        recurrenceId: null,
      })
      continue
    }
    if (ctg.startsWith('-')) warnings.push(`Lançamento ${uid} com categoria especial ${ctg} tratada como sem categoria`)
    else if (!categoryIds.has(ctg)) warnings.push(`Lançamento ${uid} com categoria inexistente ${ctg}`)

    transactions.push({
      ...base,
      id: uid,
      kind: doType === '0' ? 'income' : 'expense',
      accountId,
      toAccountId: null,
      categoryId: categoryIds.has(ctg) ? ctg : null,
      amountCents: cents,
      installment,
      recurrenceId,
    })
  }

  // --- recorrências ------------------------------------------------------
  const recurrences: Recurrence[] = all(
    db,
    `SELECT uid, DO_TYPE, REPEAT_TYPE, assetUid, toAssetUid, ctgUid, AMOUNT_SUB, MEMO, PAYEE,
            NEXT_DATE, END_DATE FROM REPEATTRANSACTION WHERE IS_DEL = 0 OR IS_DEL IS NULL`,
  ).map((r) => {
    const frequency = num(r.REPEAT_TYPE) === 1 ? ('monthly' as const) : ('unknown' as const)
    if (frequency === 'unknown') warnings.push(`Recorrência ${str(r.uid)} com REPEAT_TYPE ${str(r.REPEAT_TYPE)} desconhecido`)
    const doType = str(r.DO_TYPE)
    return {
      id: str(r.uid),
      kind: doType === '0' ? 'income' : doType === '1' ? 'expense' : 'transfer',
      frequency,
      accountId: str(r.assetUid),
      toAccountId: str(r.toAssetUid) || null,
      categoryId: categoryIds.has(str(r.ctgUid)) ? str(r.ctgUid) : null,
      amountCents: toCents(num(r.AMOUNT_SUB)),
      description: str(r.PAYEE) || str(r.MEMO),
      nextDate: localDate(num(r.NEXT_DATE), timeZone),
      endDate: num(r.END_DATE) > 0 ? localDate(num(r.END_DATE), timeZone) : null,
    }
  })

  // --- configurações -----------------------------------------------------
  const settings: Record<string, string> = {}
  for (const s of all(db, "SELECT dataTypeKey, ZDATA FROM ZETC WHERE dataTypeKey != ''")) {
    settings[str(s.dataTypeKey)] = str(s.ZDATA)
  }

  const used = new Set<string>()
  for (const t of [...transactions, ...recurrences]) if (t.categoryId) used.add(t.categoryId)
  for (const c of categories) if (used.has(c.id) && c.parentId) used.add(c.parentId)
  const keptCategories = categories.filter((c) => !deletedCategoryIds.has(c.id) || used.has(c.id))

  return { accounts, categories: keptCategories, transactions, recurrences, settings, warnings }
}

function parseInstallment(label: string, groupId: string): Transaction['installment'] {
  const m = /^\((\d+)\/(\d+)\)$/.exec(label)
  if (!m || !groupId) return null
  return { groupId, number: Number(m[1]), total: Number(m[2]) }
}

function parseRecurrenceId(uid: string): string | null {
  return /^([0-9a-f-]{36})_\d{4}-\d{2}-\d{2}_\d+$/.exec(uid)?.[1] ?? null
}
