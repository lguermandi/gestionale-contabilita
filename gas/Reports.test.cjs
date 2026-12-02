const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { runInNewContext } = require('node:vm')
const { test } = require('node:test')

test('legacy journal rows with the same date receive distinct transaction IDs', () => {
  const script = [
    readFileSync(join(__dirname, 'Entities.js'), 'utf8'),
    readFileSync(join(__dirname, 'Reports.js'), 'utf8'),
  ].join('\n')
  const context = {
    Utilities: { formatDate: (date) => date.toISOString().slice(0, 10) },
    Session: { getScriptTimeZone: () => 'UTC' },
  }
  runInNewContext(script, context)

  const transactions = context.parseTransactions_([
    ['2026-01-01', 46023, 'Banca', 'Entrata', '', 100, 0],
    ['2026-01-01', '', 'Ricavi', 'Entrata', 'Tipica', 0, 100],
    ['2026-01-01', 46023, 'Costi', 'Uscita', 'Tipica', 25, 0],
    ['2026-01-01', '', 'Banca', 'Uscita', '', 0, 25],
  ])

  assert.equal(transactions.length, 2)
  assert.equal(new Set(transactions.map(({ id }) => id)).size, 2)
  assert.deepEqual(Array.from(transactions, ({ movimenti }) => movimenti.length), [2, 2])
})

test('normalizes dates from column A, including Excel serials and Italian dates', () => {
  const script = [
    readFileSync(join(__dirname, 'Entities.js'), 'utf8'),
    readFileSync(join(__dirname, 'Reports.js'), 'utf8'),
  ].join('\n')
  const context = {
    Utilities: { formatDate: (date) => date.toISOString().slice(0, 10) },
    Session: { getScriptTimeZone: () => 'UTC' },
  }
  runInNewContext(script, context)

  const transactions = context.parseTransactions_([
    [46023, 46023, 'Banca', 'Entrata', '', 100, 0],
    [46023, 46023, 'Ricavi', 'Entrata', 'Tipica', 0, 100],
    ['02/01/2026', '02/01/2026', 'Banca', 'Entrata', '', 50, 0],
    ['02/01/2026', '02/01/2026', 'Ricavi', 'Entrata', 'Tipica', 0, 50],
    ['2026-01-03T10:30:00Z', '2026-01-03T10:30:00Z', 'Banca', 'Entrata', '', 25, 0],
    ['2026-01-03T10:30:00Z', '2026-01-03T10:30:00Z', 'Ricavi', 'Entrata', 'Tipica', 0, 25],
  ])

  assert.deepEqual(Array.from(transactions, ({ data }) => data), [
    '2026-01-01',
    '2026-01-02',
    '2026-01-03',
  ])
  assert.equal(context.normalizeLedgerDate_('31/02/2026'), '')
  assert.equal(
    runInNewContext('normalizeLedgerDate_(new Date(Date.UTC(2026, 0, 1)))', context),
    '2026-01-01',
  )
})

test('keeps unbalanced entries at ID boundaries and at the end of a legacy sheet', () => {
  const script = [
    readFileSync(join(__dirname, 'Entities.js'), 'utf8'),
    readFileSync(join(__dirname, 'Reports.js'), 'utf8'),
  ].join('\n')
  const context = {}
  runInNewContext(script, context)

  const transactions = context.parseTransactions_([
    ['2026-01-01', 'tx-unbalanced', 'Banca', 'Incasso', '', 100, 0],
    ['2026-01-01', 'tx-unbalanced', 'Ricavi', 'Incasso', 'Tipica', 0, 99.98],
    ['2026-01-02', 'tx-balanced', 'Costi', 'Acquisto', 'Tipica', 10, 0],
    ['2026-01-02', 'tx-balanced', 'Banca', 'Pagamento', '', 0, 10],
  ])

  assert.equal(transactions.length, 2)
  assert.deepEqual(Array.from(transactions, ({ id }) => id), ['tx-unbalanced', 'tx-balanced'])
  assert.equal(Number(transactions[0].movimenti.reduce((total, movement) => total + movement.dare - movement.avere, 0).toFixed(2)), 0.02)
  assert.equal(Number(transactions[1].movimenti.reduce((total, movement) => total + movement.dare - movement.avere, 0).toFixed(2)), 0)

  const legacyTail = context.parseTransactions_([
    ['2026-01-03', 46025, 'Banca', 'Incasso', '', 20, 0],
    ['2026-01-03', 46025, 'Ricavi', 'Incasso', 'Tipica', 0, 19.98],
  ])
  assert.equal(legacyTail.length, 1)
  assert.equal(Number(legacyTail[0].movimenti.reduce((total, movement) => total + movement.dare - movement.avere, 0).toFixed(2)), 0.02)
})
