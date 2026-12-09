const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { runInNewContext } = require('node:vm')
const { test } = require('node:test')

const scripts = [
  readFileSync(join(__dirname, 'Entities.js'), 'utf8'),
  readFileSync(join(__dirname, 'Reports.js'), 'utf8'),
  readFileSync(join(__dirname, 'TaxNotifications.js'), 'utf8'),
].join('\n')

function createSheet(name, rows) {
  return {
    getName: () => name,
    getLastRow: () => rows.length,
    getLastColumn: () => Math.max(7, ...rows.map(row => row.length)),
    getRange: (_row, _column, rowCount) => ({
      getValues: () => rows.slice(0, rowCount),
    }),
    getDataRange: () => ({ getValues: () => rows }),
  }
}

function createFixture(options = {}) {
  const properties = { APP_GAS_OWNER_EMAIL: 'owner@example.com' }
  const sentEmails = []
  const triggers = []
  const movementSheets = (options.rows || []).map((rows, index) => createSheet(String(2025 + index), rows))
  const movementSpreadsheet = { getSheets: () => movementSheets }
  const chartSheet = options.chartRows ? createSheet('Piano_Conti', options.chartRows) : null
  const structureSpreadsheet = { getSheetByName: name => name === 'Piano_Conti' ? chartSheet : null }
  const entity = {
    id: 'private-1',
    nomeEntita: 'Privato',
    tipologia: 'Privato',
    structureSpreadsheetId: 'structure-id',
    movementsSpreadsheetId: 'movements-id',
  }
  const context = {
    console: { log() {}, warn() {} },
    Date,
    JSON,
    Number,
    String,
    Object,
    Array,
    Math,
    RegExp,
    isFinite,
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: key => properties[key] || null,
        setProperty: (key, value) => { properties[key] = value },
        deleteProperty: key => { delete properties[key] },
      }),
    },
    SpreadsheetApp: {
      openById: id => id === 'movements-id' ? movementSpreadsheet : structureSpreadsheet,
    },
    LockService: {
      getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }),
    },
    ScriptApp: {
      getProjectTriggers: () => triggers.slice(),
      deleteTrigger: trigger => triggers.splice(triggers.indexOf(trigger), 1),
      newTrigger: handler => ({
        timeBased() { this.handler = handler; return this },
        everyDays() { return this },
        atHour() { return this },
        create() {
          const trigger = { getHandlerFunction: () => this.handler }
          triggers.push(trigger)
          return trigger
        },
      }),
    },
    Session: {
      getScriptTimeZone: () => 'Europe/Rome',
      getActiveUser: () => ({ getEmail: () => '' }),
      getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }),
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      formatDate: date => date.toISOString().slice(0, 10),
      computeDigest: (_algorithm, value) => Array.from(Buffer.from(value)),
      base64EncodeWebSafe: value => Buffer.from(value).toString('base64url'),
    },
    MailApp: {
      getRemainingDailyQuota: () => 100,
      sendEmail: email => sentEmails.push(email),
    },
  }
  runInNewContext(scripts, context)
  context.getAllEntityRecords_ = () => [entity]

  return { context, properties, sentEmails, triggers }
}

const headers = ['Data', 'ID', 'Conto', 'Descrizione', 'Gestione', 'Dare', 'Avere']
const balancedRows = [
  headers,
  ['2026-01-02', 'tx-1', 'Banca', 'Incasso', '', 100, 0],
  ['2026-01-02', '', 'Ricavi vendite', 'Vendita', 'Personale', 0, 100],
]

test('does not send an email when the private ledger has no anomalies', () => {
  const fixture = createFixture({ rows: [balancedRows] })

  const result = fixture.context.runDailyPrivateAccountingAudit()
  assert.equal(result.sent, false)
  assert.equal(result.anomalies, 0)
  assert.equal(fixture.sentEmails.length, 0)
})

test('emails the date, reference, description, and difference for an unbalanced posting', () => {
  const rows = [
    headers,
    ['2026-01-02', 'tx-unbalanced', 'Banca', 'Incasso', '', 100, 0],
    ['2026-01-02', '', 'Ricavi vendite', 'Vendita', 'Personale', 0, 99.98],
  ]
  const fixture = createFixture({ rows: [rows] })

  const result = fixture.context.runDailyPrivateAccountingAudit()

  assert.equal(result.sent, true)
  assert.equal(fixture.sentEmails.length, 1)
  assert.match(fixture.sentEmails[0].body, /tx-unbalanced/)
  assert.match(fixture.sentEmails[0].body, /2026-01-02/)
  assert.match(fixture.sentEmails[0].body, /Vendita/)
  assert.match(fixture.sentEmails[0].body, /€ 0,02/)
})

test('emails missing management and the mismatch between management and economic totals', () => {
  const rows = [
    headers,
    ['2026-01-02', 'tx-orphan', 'Banca', 'Incasso', '', 100, 0],
    ['2026-01-02', '', 'Ricavi vendite', 'Vendita senza gestione', '', 0, 100],
  ]
  const fixture = createFixture({ rows: [rows] })

  const result = fixture.context.runDailyPrivateAccountingAudit()

  assert.equal(result.sent, true)
  assert.match(fixture.sentEmails[0].body, /senza gestione contabile/)
  assert.match(fixture.sentEmails[0].body, /Totali per gestione non corrispondenti/)
  assert.match(fixture.sentEmails[0].body, /tx-orphan/)
  assert.match(fixture.sentEmails[0].body, /€ 100,00/)
})

test('flags management values that differ from the private chart mapping', () => {
  const rows = [
    headers,
    ['2026-01-02', 'tx-mapped', 'Banca', 'Incasso', '', 100, 0],
    ['2026-01-02', '', 'Ricavi vendite', 'Vendita', 'Personale', 0, 100],
  ]
  const chartRows = [
    ['Codice', 'Descrizione', 'Tipo', 'Gestione', 'Attivo'],
    ['4.01', 'Ricavi vendite', 'Ricavo', 'Lavoro', true],
  ]
  const fixture = createFixture({ rows: [rows], chartRows })

  fixture.context.runDailyPrivateAccountingAudit()

  assert.match(fixture.sentEmails[0].body, /non corrispondente alla mappatura "Lavoro"/)
})

test('suppresses an unchanged alert and installs only one daily trigger', () => {
  const rows = [
    headers,
    ['2026-01-02', 'tx-orphan', 'Banca', 'Incasso', '', 100, 0],
    ['2026-01-02', '', 'Ricavi vendite', 'Vendita senza gestione', '', 0, 100],
  ]
  const fixture = createFixture({ rows: [rows] })
  fixture.context.runDailyPrivateAccountingAudit()
  assert.equal(fixture.context.runDailyPrivateAccountingAudit().unchanged, true)
  assert.equal(fixture.sentEmails.length, 1)

  fixture.triggers.push({ getHandlerFunction: () => 'runDailyPrivateAccountingAudit' })
  fixture.context.installPrivateAccountingAuditTrigger()

  assert.equal(fixture.triggers.length, 1)
  assert.equal(fixture.triggers[0].getHandlerFunction(), 'runDailyPrivateAccountingAudit')
})
