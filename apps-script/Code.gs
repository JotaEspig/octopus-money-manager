/**
 * Octopus Money Manager — Apps Script da planilha.
 *
 * Roda DENTRO da planilha, sem depender do PC nem do app. Faz só três coisas:
 *
 *   1. onEdit               preenche ID e "Atualizado em" da linha que você digita à mão
 *                           (e troca o ID de linha copiada/colada, que ficaria duplicado);
 *   2. generateRecurrences  gera os lançamentos das recorrências vencidas (gatilho diário);
 *   3. menu "Money Manager" para rodar/instalar isso manualmente.
 *
 * NÃO calcula saldo, fatura nem gráfico — essas regras ficam em src/domain/ (TypeScript).
 *
 * Instalação: o APP envia este arquivo para a planilha pela Apps Script API
 * (src/sheets/script-install.ts) ao criar/escolher a planilha — não cole à mão,
 * senão ficam dois scripts vinculados. Depois, uma vez: menu Money Manager →
 * "Instalar gatilho diário" e autorize. O onEdit funciona sozinho.
 *
 * ATENÇÃO: as constantes SHEETS e COLUMNS duplicam src/sheets/schema.ts (aqui não dá
 * para importar TypeScript). Um teste (apps-script/code.test.ts) falha se divergirem.
 */

const SHEETS = {
  transactions: '👁️ Lançamentos',
  accounts: 'Contas',
  categories: 'Categorias',
  recurrences: 'Recorrências',
  config: 'Config',
};

// Colunas GRAVÁVEIS de cada aba de dados, na ordem da planilha.
const COLUMNS = {
  transactions: [
    'id', 'date', 'kind', 'account', 'toAccount', 'category', 'subcategory', 'amount',
    'description', 'tags', 'installmentNumber', 'installmentTotal', 'installmentGroup',
    'recurrenceId', 'excludeFromReports', 'sourceUids', 'updatedAt', 'deleted',
  ],
  accounts: ['id', 'name', 'group', 'kind', 'closingDay', 'dueDay', 'linkedAccount', 'currency', 'order', 'archived'],
  categories: ['id', 'name', 'type', 'parent', 'order', 'archived'],
  recurrences: [
    'id', 'kind', 'frequency', 'account', 'toAccount', 'category', 'subcategory', 'amount',
    'description', 'nextDate', 'endDate', 'active', 'updatedAt',
  ],
};

const MONTHLY_LABEL = 'Mensal';
const MAX_CATCH_UP = 36; // teto de ocorrências geradas por regra numa execução
const LAST_RUN_KEY = 'apps_script_last_run';

// ===========================================================================
// Lógica pura (sem SpreadsheetApp) — é o que os testes exercitam
// ===========================================================================

function sheetKey(name) {
  for (const key of ['transactions', 'accounts', 'categories', 'recurrences']) {
    if (SHEETS[key] === name) return key;
  }
  return null;
}

function isBlankCell(v) {
  return v === '' || v === null || v === undefined || v === false || String(v).trim() === '';
}

/** Linha "com conteúdo": qualquer célula além de ID e carimbo, ignorando FALSE de checkbox. */
function rowHasContent(row, key) {
  const cols = COLUMNS[key];
  return cols.some((c, i) => c !== 'id' && c !== 'updatedAt' && !isBlankCell(row[i]));
}

function isoToSerial(iso) {
  const p = iso.split('-').map(Number);
  return Date.UTC(p[0], p[1] - 1, p[2]) / 86400000 + 25569;
}

function serialToISO(serial) {
  const d = new Date(Math.round((Math.floor(serial) - 25569) * 86400000));
  return d.toISOString().slice(0, 10);
}

function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Soma meses preservando o dia; 31/jan + 1 = 28 ou 29/fev (nunca transborda). */
function addMonthsISO(iso, n) {
  const p = iso.split('-').map(Number);
  const idx = p[0] * 12 + (p[1] - 1) + n;
  const y = Math.floor(idx / 12);
  const m = (idx % 12) + 1;
  const d = Math.min(p[2], daysInMonth(y, m));
  return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
}

/**
 * Decide o que gravar nas linhas editadas.
 *
 * `rows`: valores das linhas editadas; `idCounts`: quantas vezes cada ID aparece na
 * coluna A inteira; `newId`: gerador de UUID (injetado para testar).
 * Devolve, por linha, o ID e o carimbo novos (ou os atuais) e se algo mudou.
 */
function resolveEditedRows(rows, key, idCounts, now, newId) {
  const cols = COLUMNS[key];
  const stampIdx = cols.indexOf('updatedAt');
  const sourceIdx = cols.indexOf('sourceUids');
  let changed = false;

  const out = rows.map(function (row) {
    if (!rowHasContent(row, key)) {
      return { id: row[0], stamp: stampIdx >= 0 ? row[stampIdx] : undefined, source: sourceIdx >= 0 ? row[sourceIdx] : undefined };
    }
    let id = String(row[0] === undefined || row[0] === null ? '' : row[0]).trim();
    let source = sourceIdx >= 0 ? row[sourceIdx] : undefined;
    // ID vazio, ou repetido (linha copiada e colada): este é o lançamento NOVO.
    if (id === '' || idCounts[id] > 1) {
      id = newId();
      if (source !== undefined) source = ''; // a cópia não veio do backup
    }
    const stamp = stampIdx >= 0 ? now : undefined;
    if (id !== row[0] || (stampIdx >= 0 && stamp !== row[stampIdx])) changed = true;
    return { id: id, stamp: stamp, source: source };
  });
  return { rows: out, changed: changed };
}

/**
 * Datas de ocorrência vencidas de uma regra mensal.
 * Calcula a partir da primeira data (âncora) para não derivar o dia em meses curtos.
 */
function planOccurrences(nextISO, endISO, todayISO, cap) {
  const dates = [];
  let k = 0;
  let cur = nextISO;
  while (cur <= todayISO && dates.length < cap && (!endISO || cur <= endISO)) {
    dates.push(cur);
    k++;
    cur = addMonthsISO(nextISO, k);
  }
  return { dates: dates, next: cur, finished: !!endISO && cur > endISO };
}

/** Monta a linha de lançamento (na ordem de COLUMNS.transactions) a partir de uma regra. */
function buildTransactionRow(rule, dateISO, nowISO) {
  const cells = {
    id: rule.id + '_' + dateISO + '_1',
    date: isoToSerial(dateISO),
    kind: rule.kind,
    account: rule.account,
    toAccount: rule.toAccount,
    category: rule.category,
    subcategory: rule.subcategory,
    amount: rule.amount,
    description: rule.description,
    tags: '',
    installmentNumber: '',
    installmentTotal: '',
    installmentGroup: '',
    recurrenceId: rule.id,
    excludeFromReports: false,
    sourceUids: '',
    updatedAt: nowISO,
    deleted: false,
  };
  return COLUMNS.transactions.map(function (k) {
    return cells[k] === undefined ? '' : cells[k];
  });
}

// ===========================================================================
// Integração com a planilha
// ===========================================================================

/** Dispara a cada edição feita por PESSOA na interface (não por API). */
function onEdit(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  const key = sheetKey(sheet.getName());
  if (!key) return;

  const first = Math.max(e.range.getRow(), 2);
  const last = e.range.getRow() + e.range.getNumRows() - 1;
  if (last < first) return;

  const cols = COLUMNS[key];
  const n = last - first + 1;
  const rows = sheet.getRange(first, 1, n, cols.length).getValues();

  const idColumn = sheet.getRange(2, 1, Math.max(sheet.getMaxRows() - 1, 1), 1).getValues();
  const idCounts = {};
  idColumn.forEach(function (r) {
    const id = String(r[0]).trim();
    if (id) idCounts[id] = (idCounts[id] || 0) + 1;
  });

  const result = resolveEditedRows(rows, key, idCounts, new Date().toISOString(), Utilities.getUuid);
  if (!result.changed) return;

  sheet.getRange(first, 1, n, 1).setValues(result.rows.map(function (r) { return [r.id]; }));
  const stampIdx = cols.indexOf('updatedAt');
  if (stampIdx >= 0) {
    sheet.getRange(first, stampIdx + 1, n, 1).setValues(result.rows.map(function (r) { return [r.stamp]; }));
  }
  const sourceIdx = cols.indexOf('sourceUids');
  if (sourceIdx >= 0) {
    sheet.getRange(first, sourceIdx + 1, n, 1).setValues(result.rows.map(function (r) { return [r.source]; }));
  }
}

/** Converte o valor lido de uma célula de data em AAAA-MM-DD (no fuso da planilha). */
function cellToISO(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  if (typeof v === 'number') return serialToISO(v);
  const s = String(v || '').trim();
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (br) return br[3] + '-' + br[2].padStart(2, '0') + '-' + br[1].padStart(2, '0');
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

/** Última linha com conteúdo na coluna A. `getLastRow` não serve: checkbox preenche até o fim. */
function lastUsedRow(sheet) {
  const col = sheet.getRange(1, 1, sheet.getMaxRows(), 1).getValues();
  for (let i = col.length - 1; i >= 0; i--) {
    if (!isBlankCell(col[i][0])) return i + 1;
  }
  return 1;
}

/** Gatilho diário: cria os lançamentos das recorrências vencidas. Idempotente. */
function generateRecurrences() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { skipped: true };
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const tz = ss.getSpreadsheetTimeZone();
    const todayISO = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
    const nowISO = new Date().toISOString();

    const rec = ss.getSheetByName(SHEETS.recurrences);
    const tx = ss.getSheetByName(SHEETS.transactions);
    if (!rec || !tx) throw new Error('Abas Recorrências/Lançamentos não encontradas. Rode npm run sheet:install.');

    const rc = COLUMNS.recurrences;
    const at = function (k) { return rc.indexOf(k); };
    const recLast = lastUsedRow(rec);
    if (recLast < 2) return { created: 0 };
    const rules = rec.getRange(2, 1, recLast - 1, rc.length).getValues();

    const existing = {};
    tx.getRange(2, 1, Math.max(lastUsedRow(tx) - 1, 1), 1).getValues().forEach(function (r) {
      if (!isBlankCell(r[0])) existing[String(r[0]).trim()] = true;
    });

    const newRows = [];
    const updates = []; // { row, nextDate (serial), active, stamp }
    rules.forEach(function (r, i) {
      const id = String(r[at('id')] || '').trim();
      const active = r[at('active')] !== false; // vazio conta como ativa
      if (!id || !active || String(r[at('frequency')]).trim() !== MONTHLY_LABEL) return;
      const next = cellToISO(r[at('nextDate')], tz);
      if (!next) return;
      const end = r[at('endDate')] === '' ? null : cellToISO(r[at('endDate')], tz);

      const plan = planOccurrences(next, end, todayISO, MAX_CATCH_UP);
      if (plan.dates.length === 0) return;

      const rule = {
        id: id,
        kind: r[at('kind')],
        account: r[at('account')],
        toAccount: r[at('toAccount')],
        category: r[at('category')],
        subcategory: r[at('subcategory')],
        amount: r[at('amount')],
        description: r[at('description')],
      };
      plan.dates.forEach(function (date) {
        const row = buildTransactionRow(rule, date, nowISO);
        if (existing[row[0]]) return; // já gerado antes: não duplica
        existing[row[0]] = true;
        newRows.push(row);
      });
      updates.push({ row: i + 2, next: isoToSerial(plan.next), active: !plan.finished });
    });

    if (newRows.length > 0) {
      const start = lastUsedRow(tx) + 1;
      const needed = start + newRows.length - 1;
      if (needed > tx.getMaxRows()) tx.insertRowsAfter(tx.getMaxRows(), needed - tx.getMaxRows() + 500);
      tx.getRange(start, 1, newRows.length, COLUMNS.transactions.length).setValues(newRows);
    }
    updates.forEach(function (u) {
      rec.getRange(u.row, at('nextDate') + 1).setValue(u.next);
      rec.getRange(u.row, at('active') + 1).setValue(u.active);
      rec.getRange(u.row, at('updatedAt') + 1).setValue(nowISO);
    });

    setConfig(ss, LAST_RUN_KEY, nowISO, 'Última execução do Apps Script (UTC). Não edite.');
    return { created: newRows.length };
  } finally {
    lock.releaseLock();
  }
}

/** Grava/atualiza uma chave na aba Config (A=chave, B=valor, C=descrição). */
function setConfig(ss, key, value, description) {
  const sheet = ss.getSheetByName(SHEETS.config);
  if (!sheet) return;
  const col = sheet.getRange(1, 1, sheet.getMaxRows(), 1).getValues();
  let row = -1;
  let lastFilled = 1;
  for (let i = 0; i < col.length; i++) {
    if (col[i][0] === key) row = i + 1;
    if (!isBlankCell(col[i][0])) lastFilled = i + 1;
  }
  if (row < 0) row = lastFilled + 1;
  sheet.getRange(row, 1, 1, 3).setValues([[key, value, description]]);
}

// ===========================================================================
// Menu e gatilhos
// ===========================================================================

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Money Manager')
    .addItem('Gerar recorrências agora', 'runGenerateRecurrences')
    .addItem('Instalar gatilho diário', 'installTriggers')
    .addToUi();
}

function runGenerateRecurrences() {
  const r = generateRecurrences();
  SpreadsheetApp.getActiveSpreadsheet().toast(
    r && r.skipped ? 'Já está rodando — tente de novo em instantes.' : (r.created || 0) + ' lançamento(s) criado(s).',
    'Money Manager'
  );
}

/** Cria o gatilho diário (por volta das 3h), sem duplicar. Rode UMA vez. */
function installTriggers() {
  const exists = ScriptApp.getProjectTriggers().some(function (t) {
    return t.getHandlerFunction() === 'generateRecurrences';
  });
  if (!exists) {
    ScriptApp.newTrigger('generateRecurrences').timeBased().everyDays(1).atHour(3).create();
  }
  SpreadsheetApp.getActiveSpreadsheet().toast(
    exists ? 'O gatilho diário já estava instalado.' : 'Gatilho diário instalado (todo dia por volta das 3h).',
    'Money Manager'
  );
}
