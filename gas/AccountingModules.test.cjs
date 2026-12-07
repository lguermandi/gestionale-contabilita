const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { runInNewContext } = require('node:vm')
const { test } = require('node:test')

const scripts = [
  readFileSync(join(__dirname, 'API.js'), 'utf8'),
  readFileSync(join(__dirname, 'Entities.js'), 'utf8'),
  readFileSync(join(__dirname, 'AccountingModules.js'), 'utf8'),
].join('\n')

const recordId = '11111111-1111-4111-8111-111111111111'
const transactionId = '22222222-2222-4222-8222-222222222222'

class MockSheet {
  constructor(name, rows = []) {
    this.name = name
    this.rows = rows.map(row => [...row])
  }

  getName() {
    return this.name
  }

  getLastRow() {
    for (let index = this.rows.length - 1; index >= 0; index -= 1) {
      if (this.rows[index].some(value => value !== '' && value !== null && value !== undefined)) {
        return index + 1
      }
    }
    return 0
  }

  getLastColumn() {
    return Math.max(0, ...this.rows.map(row => row.length))
  }

  getRange(row, column, rowCount = 1, columnCount = 1) {
    const sheet = this
    const range = {
      getValues() {
        return Array.from({ length: rowCount }, (_, rowOffset) => (
          Array.from({ length: columnCount }, (_, columnOffset) => (
            sheet.rows[row + rowOffset - 1]?.[column + columnOffset - 1] ?? ''
          ))
        ))
      },
      getValue() {
        return sheet.rows[row - 1]?.[column - 1] ?? ''
      },
      setValues(values) {
        values.forEach((valuesRow, rowOffset) => {
          const targetRow = row + rowOffset - 1
          while (sheet.rows.length <= targetRow) sheet.rows.push([])
          valuesRow.forEach((value, columnOffset) => {
            sheet.rows[targetRow][column + columnOffset - 1] = value
          })
        })
        return range
      },
      setValue(value) {
        while (sheet.rows.length < row) sheet.rows.push([])
        sheet.rows[row - 1][column - 1] = value
        return range
      },
      setFontWeight() {
        return range
      },
    }
    return range
  }

  setFrozenRows() {}

  deleteRow(row) {
    this.rows.splice(row - 1, 1)
  }
}

class MockSpreadsheet {
  constructor(sheets = []) {
    this.sheets = new Map(sheets.map(sheet => [sheet.name, sheet]))
  }

  getSheetByName(name) {
    return this.sheets.get(name) || null
  }

  getSheets() {
    return [...this.sheets.values()]
  }

  insertSheet(name) {
    if (this.sheets.has(name)) throw new Error(`Sheet already exists: ${name}`)
    const sheet = new MockSheet(name)
    this.sheets.set(name, sheet)
    return sheet
  }
}

function createContext() {
  let uuid = 0
  let currentUsername = 'admin'
  const structure = new MockSpreadsheet([
    new MockSheet('Cespiti_Ammortamenti', [
      ['ID', 'Stato', 'Data_Aggiornamento', 'Dettaglio_JSON'],
      [recordId, 'attivo', '', JSON.stringify({ id: recordId, descrizione: 'Macchinario' })],
    ]),
  ])
  const movements = new MockSpreadsheet()
  const context = {
    SpreadsheetApp: { flush() {} },
    LockService: {
      getScriptLock: () => ({ waitLock() {}, releaseLock() {} }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: key => key === 'ACCOUNTING_ADMIN_USERNAME' ? 'admin' : '',
      }),
    },
    Utilities: {
      getUuid: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, '0')}`,
    },
    sanitizeString_: value => String(value || '').trim().replace(/[\x00-\x1F\x7F]/g, '').slice(0, 200),
  }
  runInNewContext(scripts, context)
  context.requireSession_ = token => {
    if (!['admin-token', 'member-token'].includes(token)) throw new Error('SESSION_EXPIRED')
    return { user: { username: currentUsername } }
  }
  context.getSpreadsheetForSession_ = () => structure
  context.getMovementSpreadsheetForSession_ = () => movements
  context.setUser = username => { currentUsername = username }
  return { context, structure, movements }
}

function transaction(overrides = {}) {
  return {
    id: transactionId,
    data: '2026-03-31',
    totale: 100,
    movimenti: [
      { conto: 'Banca c/c', descrizione: 'Incasso', gestione: '', dare: 100, avere: 0 },
      { conto: 'Ricavi vendite', descrizione: 'Incasso', gestione: 'Tipica', dare: 0, avere: 100 },
    ],
    ...overrides,
  }
}

test('crea retrocompatibilmente i fogli contabili preservando dati esistenti', () => {
  const { context, structure } = createContext()
  context.ensureEntityAccountingSheets_(structure)

  for (const name of [
    'Cespiti_Ammortamenti',
    'Ratei_Risconti',
    'Riconciliazioni_Bancarie',
    'Audit_Log',
    'Lock_Date',
    'Chiusure_Esercizio',
  ]) {
    assert.ok(structure.getSheetByName(name), `missing ${name}`)
  }
  assert.equal(structure.getSheetByName('Cespiti_Ammortamenti').getLastRow(), 2)
  assert.deepEqual(
    structure.getSheetByName('Lock_Date').getRange(1, 1, 1, 6).getValues()[0],
    ['ID', 'Locked_Until_Date', 'Locked_Periods_JSON', 'Locked_Years_JSON', 'Aggiornato_il', 'Aggiornato_da'],
  )
})

test('persiste CRUD dei moduli e registra le modifiche nell’Audit_Log', () => {
  const { context } = createContext()
  context.ensureEntityAccountingSheets_(context.getSpreadsheetForSession_())
  const created = context.saveAccountingModuleRecord_('member-token', 'Ratei_Risconti', {
    id: recordId,
    stato: 'attivo',
    importo: 125.75,
  })

  assert.equal(created.id, recordId)
  assert.equal(context.getAccountingModuleRecords_('member-token', 'Ratei_Risconti')[0].importo, 125.75)
  const deleted = context.deleteAccountingModuleRecord_('member-token', 'Ratei_Risconti', recordId)
  assert.equal(deleted.deleted, true)
  assert.equal(deleted.id, recordId)
  assert.equal(context.getAccountingModuleRecords_('member-token', 'Ratei_Risconti').length, 0)
  context.saveAccountingModuleRecord_('member-token', 'Riconciliazioni_Bancarie', {
    id: transactionId,
    stato: 'riconciliata',
    riferimento: 'ESTRATTO-1',
  })
  assert.deepEqual(
    Array.from(context.getAccountingAuditLog_('member-token'), item => item.azione),
    ['create', 'delete', 'reconcile'],
  )
})

test('registra chiusura e riapertura esercizio una sola volta per anno', () => {
  const { context } = createContext()
  context.saveAccountingClosureRecord_('admin-token', {
    id: recordId,
    esercizio: 2025,
    stato: 'chiusa',
    risultato: 1250,
  })

  assert.throws(
    () => context.saveAccountingClosureRecord_('admin-token', {
      id: transactionId,
      esercizio: 2025,
      stato: 'chiusa',
    }),
    /Esiste già una chiusura per l’esercizio 2025/,
  )

  context.saveAccountingClosureRecord_('admin-token', {
    id: recordId,
    esercizio: 2025,
    stato: 'riaperta',
    risultato: 1250,
  })
  assert.equal(context.getAccountingClosureRecords_('member-token')[0].stato, 'riaperta')
  assert.deepEqual(
    Array.from(context.getAccountingAuditLog_('member-token'), item => item.azione),
    ['close', 'reopen'],
  )
})

test('recupera le spese di tutti gli esercizi per lo scadenzario', () => {
  const { context, structure } = createContext()
  structure.sheets.set('Spese', new MockSheet('Spese', [
    ['ID', 'Anno', 'Numero', 'Data', 'Fornitore', 'Totale', 'Stato', 'Dettaglio JSON'],
    [recordId, 2024, 'FT-24', '2024-12-10', 'Fornitore', 100, 'registrata', JSON.stringify({
      id: recordId,
      data: '2024-12-10',
      numeroDocumento: 'FT-24',
      tipoDocumento: 'TD01',
      totale: 100,
      dataScadenza: '2025-01-10',
      fornitore: { ragioneSociale: 'Fornitore' },
      payments: [],
    })],
  ]))

  assert.deepEqual(Array.from(context.getExpenses_('member-token', 'all'), item => item.id), [recordId])
  assert.deepEqual(Array.from(context.getExpenses_('member-token', '2024'), item => item.id), [recordId])
  assert.deepEqual(Array.from(context.getExpenses_('member-token', '2025'), item => item.id), [])
})

test('limita configurazione Lock Date e sblocco esplicito all’amministratore', () => {
  const { context } = createContext()
  context.ensureEntityAccountingSheets_(context.getSpreadsheetForSession_())

  context.setUser('member')
  assert.throws(
    () => context.saveAccountingLockConfig_('member-token', { lockedUntilDate: '2026-03-31' }),
    /autorizzazione dell’amministratore/,
  )
  context.setUser('admin')
  context.saveAccountingLockConfig_('admin-token', {
    lockedUntilDate: '2026-03-31',
    lockedPeriods: ['2026-05'],
    lockedYears: [2024],
  })
  context.setUser('member')
  assert.deepEqual(JSON.parse(JSON.stringify(context.getAccountingLockConfig_('member-token'))), {
    lockedUntilDate: '2026-03-31',
    lockedPeriods: ['2026-05'],
    lockedYears: [2024],
  })
  assert.throws(
    () => context.assertAccountingPeriodUnlocked_('member-token', '2026-03-31'),
    /PERIOD_LOCKED/,
  )
  assert.throws(
    () => context.assertAccountingPeriodUnlocked_('member-token', '2026-03-31', null, {
      motivazione: 'Rettifica autorizzata',
    }),
    /autorizzazione dell’amministratore/,
  )
  context.setUser('admin')
  assert.doesNotThrow(
    () => context.assertAccountingPeriodUnlocked_('admin-token', '2026-03-31', null, {
      motivazione: 'Rettifica autorizzata',
    }),
  )
  context.setUser('member')
  assert.doesNotThrow(
    () => context.assertAccountingPeriodUnlocked_('member-token', '2026-04-01'),
  )
})

test('controlla Lock Date server-side su creazione, modifica e cancellazione Prima Nota', () => {
  const { context, movements, structure } = createContext()
  context.saveAccountingLockConfig_('admin-token', { lockedUntilDate: '2026-03-31' })

  context.setUser('member')
  assert.throws(
    () => context.appendTransaction_('member-token', transaction(), 'business'),
    /PERIOD_LOCKED/,
  )
  assert.equal(movements.getSheets().length, 0)

  context.setUser('admin')
  context.appendTransaction_('admin-token', transaction(), 'business', null, {
    motivazione: 'Registrazione approvata dall’amministratore',
  })
  const journal = movements.getSheetByName('AZIENDA_2026')
  assert.equal(journal.getLastRow(), 3)

  context.setUser('member')
  assert.throws(
    () => context.updateTransaction_('member-token', transaction({
      movimenti: [
        { conto: 'Banca c/c', descrizione: 'Modifica', gestione: '', dare: 100, avere: 0 },
        { conto: 'Ricavi vendite', descrizione: 'Modifica', gestione: 'Tipica', dare: 0, avere: 100 },
      ],
    }), 'business'),
    /PERIOD_LOCKED/,
  )
  assert.throws(
    () => context.deleteTransaction_('member-token', transactionId, 'business'),
    /PERIOD_LOCKED/,
  )

  context.setUser('admin')
  context.updateTransaction_('admin-token', transaction({
    movimenti: [
      { conto: 'Banca c/c', descrizione: 'Modifica', gestione: '', dare: 100, avere: 0 },
      { conto: 'Ricavi vendite', descrizione: 'Modifica', gestione: 'Tipica', dare: 0, avere: 100 },
    ],
  }), 'business', null, { motivazione: 'Correzione approvata' })
  assert.equal(journal.getLastRow(), 3)
  assert.equal(journal.getRange(2, 4).getValue(), 'Modifica')

  context.deleteTransaction_('admin-token', transactionId, 'business', null, {
    motivazione: 'Eliminazione approvata',
  })
  assert.equal(journal.getLastRow(), 1)
  assert.ok(structure.getSheetByName('Audit_Log').getLastRow() >= 5)
})

test('controlla il Lock Date sui pagamenti documentali e mantiene l’idempotenza', () => {
  const { context, movements, structure } = createContext()
  const invoice = {
    id: recordId,
    documentType: 'TD01',
    numero: '2026/0001',
    cliente: { ragioneSociale: 'Cliente' },
    totali: { totale: 100 },
    payments: [],
    pagamento: { incassata: false },
    conti: { clienti: 'Crediti v/clienti' },
  }
  structure.sheets.set('Fatture', new MockSheet('Fatture', [
    ['ID', 'Anno', 'Numero', 'Data', 'Cliente', 'Totale', 'Stato', 'Dettaglio JSON'],
    [recordId, 2026, '2026/0001', '2026-03-10', 'Cliente', 100, 'emessa', JSON.stringify(invoice)],
  ]))
  context.saveAccountingLockConfig_('admin-token', { lockedUntilDate: '2026-03-31' })
  const payment = {
    data: '2026-03-31',
    importo: 25,
    conto: 'Banca c/c',
    linkedTransactionId: transactionId,
  }

  context.setUser('member')
  assert.throws(
    () => context.registerDocumentPayment_('member-token', 'invoice', recordId, payment, 'entity-sheet'),
    /PERIOD_LOCKED/,
  )
  assert.equal(movements.getSheets().length, 0)
  assert.deepEqual(JSON.parse(structure.getSheetByName('Fatture').getRange(2, 8).getValue()).payments, [])

  context.setUser('admin')
  const result = context.registerDocumentPayment_(
    'admin-token',
    'invoice',
    recordId,
    payment,
    'entity-sheet',
    { motivazione: 'Incasso autorizzato' },
  )
  assert.equal(result.duplicate, false)
  assert.equal(movements.getSheetByName('2026').getLastRow(), 3)
  const retry = context.registerDocumentPayment_(
    'admin-token',
    'invoice',
    recordId,
    payment,
    'entity-sheet',
  )
  assert.equal(retry.duplicate, true)
  assert.equal(movements.getSheetByName('2026').getLastRow(), 3)
})
