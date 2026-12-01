const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { runInNewContext } = require('node:vm')
const { test } = require('node:test')

test('legacy journal rows with the same date receive distinct transaction IDs', () => {
  const script = readFileSync(join(__dirname, 'Reports.js'), 'utf8')
  const context = {}
  runInNewContext(script, context)

  const transactions = context.parseTransactions_([
    ['2026-01-01', 46023, 'Banca', 'Entrata', '', 100, 0],
    ['2026-01-01', 46023, 'Ricavi', 'Entrata', 'Tipica', 0, 100],
    ['2026-01-01', 46023, 'Costi', 'Uscita', 'Tipica', 25, 0],
    ['2026-01-01', 46023, 'Banca', 'Uscita', '', 0, 25],
  ])

  assert.equal(transactions.length, 2)
  assert.equal(new Set(transactions.map(({ id }) => id)).size, 2)
  assert.deepEqual(Array.from(transactions, ({ movimenti }) => movimenti.length), [2, 2])
})
