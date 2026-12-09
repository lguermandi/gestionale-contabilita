const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { runInNewContext } = require('node:vm')
const { test } = require('node:test')

const scripts = [
  readFileSync(join(__dirname, 'Auth.js'), 'utf8'),
  readFileSync(join(__dirname, 'Payroll.js'), 'utf8')
].join('\n')

function createWorkersSheet() {
  const rows = [
    ['ID', 'Tipo', 'Nome', 'Codice Fiscale', 'IBAN', 'Email', 'Dettaglio JSON'],
    ['worker-1', 'subordinate', 'Mario Rossi', 'RSSMRA80A01H501U', '', '', JSON.stringify({
      codiceFiscale: 'RSSMRA80A01H501U'
    })],
    ['worker-2', 'subordinate', 'Anna Bianchi', 'BNNANN90A41A001X', '', '', JSON.stringify({
      codiceFiscale: 'BNNANN90A41A001X'
    })],
    ['worker-3', 'subordinate', 'Dato incompleto', '', '', '', '{']
  ]
  return {
    getLastRow: () => rows.length,
    getRange: (row, column, rowCount, columnCount) => ({
      getValues: () => Array.from({ length: rowCount }, (_, rowOffset) => (
        Array.from({ length: columnCount }, (_, columnOffset) => (
          rows[row + rowOffset - 1]?.[column + columnOffset - 1] ?? ''
        ))
      ))
    })
  }
}

test('il self-service restituisce solo i cedolini associati al Codice Fiscale dell’utente', () => {
  const context = {}
  runInNewContext(scripts, context)
  const payslips = [
    { id: 'slip-1', workerId: 'worker-1' },
    { id: 'slip-2', workerId: 'worker-2' },
    { id: 'slip-3', workerId: 'worker-3' }
  ]
  const filtered = context.filterSelfServicePayslips_(
    payslips,
    createWorkersSheet(),
    context.normalizeTaxCode_(' rssmra 80a01h501u ')
  )

  assert.equal(JSON.stringify(filtered.map(payslip => payslip.id)), '["slip-1"]')
})
