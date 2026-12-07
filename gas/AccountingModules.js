const ACCOUNTING_MODULE_SHEETS_ = {
  Cespiti_Ammortamenti: {
    name: 'Cespiti_Ammortamenti',
    headers: ['ID', 'Stato', 'Data_Aggiornamento', 'Dettaglio_JSON']
  },
  Ratei_Risconti: {
    name: 'Ratei_Risconti',
    headers: ['ID', 'Stato', 'Data_Aggiornamento', 'Dettaglio_JSON']
  },
  Riconciliazioni_Bancarie: {
    name: 'Riconciliazioni_Bancarie',
    headers: ['ID', 'Stato', 'Data_Aggiornamento', 'Dettaglio_JSON']
  }
};
const ACCOUNTING_AUDIT_HEADERS_ = [
  'ID', 'Timestamp', 'Azione', 'Target_ID', 'Sintesi_Modifiche', 'Utente', 'Dettaglio_JSON'
];
const ACCOUNTING_LOCK_HEADERS_ = [
  'ID', 'Locked_Until_Date', 'Locked_Periods_JSON', 'Locked_Years_JSON', 'Aggiornato_il', 'Aggiornato_da'
];
const ACCOUNTING_CLOSURE_HEADERS_ = [
  'ID', 'Esercizio', 'Stato', 'Data_Aggiornamento', 'Dettaglio_JSON'
];

function getAccountingModuleRecords_(token, moduleName, spreadsheetId) {
  requireSession_(token);
  const schema = accountingModuleSchema_(moduleName);
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  ensureEntityAccountingSheets_(spreadsheet);
  const sheet = spreadsheet.getSheetByName(schema.name);
  if (sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, schema.headers.length).getValues()
    .map(row => parseAccountingRecord_(row[3], schema.name));
}

function saveAccountingModuleRecord_(token, moduleName, source, spreadsheetId) {
  const session = requireSession_(token);
  const schema = accountingModuleSchema_(moduleName);
  const record = normalizeAccountingModuleRecord_(source);
  const detail = serializeAccountingRecord_(record);
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    ensureEntityAccountingSheets_(spreadsheet);
    const sheet = spreadsheet.getSheetByName(schema.name);
    const rowIndex = findAccountingRecordRow_(sheet, record.id);
    const updatedAt = new Date().toISOString();
    const state = String(record.stato || record.status || 'attivo').trim().slice(0, 40);
    const targetRow = rowIndex || sheet.getLastRow() + 1;
    sheet.getRange(targetRow, 1, 1, schema.headers.length).setValues([[
      record.id, state, updatedAt, detail
    ]]);
    const action = schema.name === 'Riconciliazioni_Bancarie'
      ? 'reconcile'
      : rowIndex ? 'update' : 'create';
    appendAccountingAuditLog_(spreadsheet, session, action,
      record.id, `${rowIndex ? 'Aggiornato' : 'Creato'} record ${schema.name}.`, {
        modulo: schema.name
      });
    SpreadsheetApp.flush();
    return record;
  } finally {
    lock.releaseLock();
  }
}

function deleteAccountingModuleRecord_(token, moduleName, recordId, spreadsheetId) {
  const session = requireSession_(token);
  const schema = accountingModuleSchema_(moduleName);
  const id = validateAccountingRecordId_(recordId);
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    ensureEntityAccountingSheets_(spreadsheet);
    const sheet = spreadsheet.getSheetByName(schema.name);
    const rowIndex = findAccountingRecordRow_(sheet, id);
    if (!rowIndex) throw new Error(`Record ${schema.name} non trovato.`);
    sheet.deleteRow(rowIndex);
    appendAccountingAuditLog_(spreadsheet, session, 'delete', id,
      `Eliminato record ${schema.name}.`, { modulo: schema.name });
    SpreadsheetApp.flush();
    return { deleted: true, id: id };
  } finally {
    lock.releaseLock();
  }
}

function getAccountingLockConfig_(token, spreadsheetId) {
  requireSession_(token);
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  ensureEntityAccountingSheets_(spreadsheet);
  const sheet = spreadsheet.getSheetByName('Lock_Date');
  if (sheet.getLastRow() < 2) {
    return { lockedUntilDate: '', lockedPeriods: [], lockedYears: [] };
  }
  const row = sheet.getRange(2, 1, 1, ACCOUNTING_LOCK_HEADERS_.length).getValues()[0];
  return normalizeAccountingLockConfig_({
    lockedUntilDate: normalizeLockDate_(row[1], 'Locked_Until_Date'),
    lockedPeriods: parseAccountingJsonArray_(row[2], 'Locked_Periods_JSON'),
    lockedYears: parseAccountingJsonArray_(row[3], 'Locked_Years_JSON')
  });
}

function saveAccountingLockConfig_(token, source, spreadsheetId) {
  const session = requireAccountingAdministrator_(token);
  const config = normalizeAccountingLockConfig_(source);
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    ensureEntityAccountingSheets_(spreadsheet);
    const sheet = spreadsheet.getSheetByName('Lock_Date');
    const updatedAt = new Date().toISOString();
    sheet.getRange(2, 1, 1, ACCOUNTING_LOCK_HEADERS_.length).setValues([[
      'config',
      config.lockedUntilDate,
      JSON.stringify(config.lockedPeriods),
      JSON.stringify(config.lockedYears),
      updatedAt,
      session.user.username
    ]]);
    appendAccountingAuditLog_(spreadsheet, session, 'update', 'Lock_Date',
      'Aggiornata la configurazione dei periodi contabili bloccati.', config);
    SpreadsheetApp.flush();
    return config;
  } finally {
    lock.releaseLock();
  }
}

function getAccountingClosureRecords_(token, spreadsheetId) {
  requireSession_(token);
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  ensureEntityAccountingSheets_(spreadsheet);
  const sheet = spreadsheet.getSheetByName('Chiusure_Esercizio');
  if (sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, ACCOUNTING_CLOSURE_HEADERS_.length).getValues()
    .map(row => parseAccountingRecord_(row[4], 'Chiusure_Esercizio'));
}

function saveAccountingClosureRecord_(token, source, spreadsheetId) {
  const session = requireAccountingAdministrator_(token);
  const record = normalizeAccountingModuleRecord_(source);
  const year = Number(record.esercizio);
  const state = String(record.stato || '');
  if (!Number.isInteger(year) || year < 1000 || year > 9998) {
    throw new Error('Esercizio di chiusura non valido.');
  }
  if (!['bozza', 'chiusa', 'riaperta'].includes(state)) {
    throw new Error('Stato della chiusura non valido.');
  }
  const detail = serializeAccountingRecord_(record);
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    ensureEntityAccountingSheets_(spreadsheet);
    const sheet = spreadsheet.getSheetByName('Chiusure_Esercizio');
    const rowIndex = findAccountingRecordRow_(sheet, record.id);
    if (!rowIndex && sheet.getLastRow() > 1) {
      const years = sheet.getRange(2, 2, sheet.getLastRow() - 1, 1).getValues().flat().map(Number);
      if (years.includes(year)) throw new Error(`Esiste già una chiusura per l’esercizio ${year}.`);
    }
    const targetRow = rowIndex || sheet.getLastRow() + 1;
    sheet.getRange(targetRow, 1, 1, ACCOUNTING_CLOSURE_HEADERS_.length).setValues([[
      record.id, year, state, new Date().toISOString(), detail
    ]]);
    const action = state === 'chiusa' ? 'close' : state === 'riaperta' ? 'reopen'
      : rowIndex ? 'update' : 'create';
    appendAccountingAuditLog_(spreadsheet, session, action, record.id,
      `${rowIndex ? 'Aggiornata' : 'Creata'} chiusura esercizio ${year}: ${state}.`, {
        esercizio: year,
        stato: state
      });
    SpreadsheetApp.flush();
    return record;
  } finally {
    lock.releaseLock();
  }
}

function getAccountingAuditLog_(token, spreadsheetId) {
  requireSession_(token);
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  ensureEntityAccountingSheets_(spreadsheet);
  const sheet = spreadsheet.getSheetByName('Audit_Log');
  if (sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, ACCOUNTING_AUDIT_HEADERS_.length).getValues()
    .map(row => ({
      id: String(row[0] || ''),
      timestamp: String(row[1] || ''),
      azione: String(row[2] || ''),
      targetId: String(row[3] || ''),
      sintesiModifiche: String(row[4] || ''),
      userId: String(row[5] || ''),
      dettaglio: JSON.parse(String(row[6] || '{}'))
    }));
}

function assertAccountingPeriodUnlocked_(token, entryDate, spreadsheetId, administrativeUnlock) {
  const session = requireSession_(token);
  const date = normalizeLockDate_(entryDate, 'Data della registrazione');
  const config = getAccountingLockConfig_(token, spreadsheetId);
  const period = date.slice(0, 7);
  const year = Number(date.slice(0, 4));
  const locked = Boolean(config.lockedUntilDate && date <= config.lockedUntilDate)
    || config.lockedPeriods.includes(period)
    || config.lockedYears.includes(year);
  if (!locked) return;

  const reason = String(administrativeUnlock && administrativeUnlock.motivazione || '').trim();
  if (!reason) throw new Error(`PERIOD_LOCKED: Il periodo contabile del ${date} è bloccato.`);
  const adminSession = requireAccountingAdministrator_(token);
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  appendAccountingAuditLog_(spreadsheet, adminSession, 'update', 'Lock_Date',
    `Sblocco amministrativo della registrazione del ${date}: ${reason.slice(0, 500)}.`, {
      data: date,
      motivazione: reason.slice(0, 500),
      utente: session.user.username
    });
}

function requireAccountingAdministrator_(token) {
  const session = requireSession_(token);
  const properties = PropertiesService.getScriptProperties();
  const adminUsername = String(
    properties.getProperty('ACCOUNTING_ADMIN_USERNAME')
      || properties.getProperty('APP_USERNAME')
      || ''
  ).trim();
  if (!adminUsername || String(session.user.username || '').toLowerCase() !== adminUsername.toLowerCase()) {
    throw new Error('È richiesta l’autorizzazione dell’amministratore contabile.');
  }
  return session;
}

function accountingModuleSchema_(moduleName) {
  const name = String(moduleName || '');
  if (!Object.prototype.hasOwnProperty.call(ACCOUNTING_MODULE_SHEETS_, name)) {
    throw new Error('Modulo contabile non supportato.');
  }
  return ACCOUNTING_MODULE_SHEETS_[name];
}

function normalizeAccountingModuleRecord_(source) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw new Error('Record del modulo contabile non valido.');
  }
  const record = Object.assign({}, source);
  record.id = validateAccountingRecordId_(record.id);
  return record;
}

function validateAccountingRecordId_(value) {
  const id = String(value || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('Identificativo del record contabile non valido.');
  return id;
}

function serializeAccountingRecord_(record) {
  const value = JSON.stringify(record);
  if (value.length > 40000) throw new Error('Il dettaglio del record contabile supera il limite consentito.');
  return value;
}

function parseAccountingRecord_(value, sheetName) {
  const record = JSON.parse(String(value || '{}'));
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    throw new Error(`Record non valido nel foglio ${sheetName}.`);
  }
  return record;
}

function findAccountingRecordRow_(sheet, id) {
  if (sheet.getLastRow() < 2) return 0;
  const ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues().flat().map(String);
  const index = ids.indexOf(id);
  return index < 0 ? 0 : index + 2;
}

function appendAccountingAuditLog_(spreadsheet, session, action, targetId, summary, detail) {
  const sheet = spreadsheet.getSheetByName('Audit_Log')
    || spreadsheet.insertSheet('Audit_Log');
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, ACCOUNTING_AUDIT_HEADERS_.length)
      .setValues([ACCOUNTING_AUDIT_HEADERS_])
      .setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  const timestamp = new Date().toISOString();
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, ACCOUNTING_AUDIT_HEADERS_.length).setValues([[
    Utilities.getUuid(),
    timestamp,
    action,
    String(targetId || ''),
    String(summary || '').slice(0, 500),
    String(session.user.username || ''),
    JSON.stringify(detail || {})
  ]]);
}

function normalizeAccountingLockConfig_(source) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw new Error('Configurazione Lock Date non valida.');
  }
  const lockedUntilDate = normalizeLockDate_(source.lockedUntilDate || '', 'Locked_Until_Date');
  const lockedPeriods = normalizeLockArray_(source.lockedPeriods, 'lockedPeriods');
  lockedPeriods.forEach(period => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
      throw new Error(`Periodo di blocco non valido: ${period}.`);
    }
  });
  const lockedYears = normalizeLockArray_(source.lockedYears, 'lockedYears').map(Number);
  lockedYears.forEach(year => {
    if (!Number.isInteger(year) || year < 1000 || year > 9999) {
      throw new Error(`Esercizio bloccato non valido: ${year}.`);
    }
  });
  return {
    lockedUntilDate: lockedUntilDate,
    lockedPeriods: [...new Set(lockedPeriods)],
    lockedYears: [...new Set(lockedYears)]
  };
}

function normalizeLockArray_(value, label) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error(`Il campo ${label} deve essere un elenco.`);
  return value.map(item => String(item).trim()).filter(Boolean);
}

function parseAccountingJsonArray_(value, label) {
  const parsed = String(value || '').trim() ? JSON.parse(String(value)) : [];
  if (!Array.isArray(parsed)) throw new Error(`Configurazione ${label} non valida.`);
  return parsed;
}

function normalizeLockDate_(value, label) {
  if (value === undefined || value === null || value === '') return '';
  const date = normalizeLedgerDate_(value);
  if (!date) throw new Error(`${label} non valida.`);
  return date;
}
