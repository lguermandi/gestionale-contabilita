const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { runInNewContext } = require('node:vm')
const { test } = require('node:test')

const scripts = [
  readFileSync(join(__dirname, 'API.js'), 'utf8'),
  readFileSync(join(__dirname, 'Entities.js'), 'utf8'),
  readFileSync(join(__dirname, 'RecurringInvoices.js'), 'utf8'),
  readFileSync(join(__dirname, 'InvoiceExport.js'), 'utf8'),
].join('\n')

const clientId = '11111111-1111-4111-8111-111111111111'
const ruleId = '22222222-2222-4222-8222-222222222222'
const customer = {
  id: clientId,
  ragioneSociale: 'Cliente S.r.l.',
  indirizzo: 'Via Roma 1',
  partitaIva: '12345678901',
  email: 'cliente@example.it',
}

function createContext() {
  const rows = [
    ['ID', 'Dettaglio JSON'],
    [clientId, JSON.stringify(customer)],
  ]
  const customerSheet = {
    getLastRow: () => rows.length,
    getRange(row, column, rowCount = 1) {
      return {
        getValues: () => rows.slice(row - 1, row - 1 + rowCount).map(values => values.slice(column - 1)),
        getValue: () => rows[row - 1][column - 1],
      }
    },
  }
  const spreadsheet = {
    getSheetByName: name => name === 'Clienti' ? customerSheet : null,
    insertSheet: () => { throw new Error('Unexpected sheet creation in test') },
  }
  const context = {
    sanitizeString_: value => String(value || '').trim(),
    SpreadsheetApp: { flush() {} },
  }
  runInNewContext(scripts, context)
  return { context, spreadsheet }
}

function recurringRule(overrides = {}) {
  return {
    id: ruleId,
    clientId,
    cliente: customer,
    frequency: 'monthly',
    issueDay: 31,
    startDate: '2025-12-01',
    status: 'active',
    linee: [{
      id: 'line-1',
      descrizione: 'Assistenza',
      quantita: 1,
      prezzoUnitario: 100,
      revenueAccount: 'Ricavi da servizi',
      atecoCode: '62.01.00',
      vatRate: 22,
      discountPercent: 10,
    }],
    regimeFiscale: 'RF01',
    conti: {
      clienti: 'Crediti v/clienti',
      ricavi: 'Ricavi da servizi',
      iva: 'IVA a debito',
      ritenute: 'Erario c/ritenute',
      cassa: 'Contributi previdenziali',
      gestione: 'Tipica',
    },
    generationMode: 'draft',
    ...overrides,
  }
}

test('calcola scadenze ricorrenti mensili e previene duplicati tra mesi e anni', () => {
  const { context } = createContext()
  const due = context.getDueRecurringInvoices_([
    recurringRule(),
  ], [{ recurringRuleId: ruleId, recurringPeriod: '2025-12' }], '2026-02-28')
  const result = JSON.parse(JSON.stringify(due))

  assert.deepEqual(result.map(item => [item.period, item.issueDate]), [
    ['2026-01', '2026-01-31'],
    ['2026-02', '2026-02-28'],
  ])
  assert.deepEqual(result[0].invoice.linee[0], {
    id: 'line-1',
    descrizione: 'Assistenza',
    quantita: 1,
    prezzoBaseUnitario: 100,
    prezzoUnitario: 90,
    scontoPercentuale: 10,
    scontoUnitario: 10,
    originePrezzo: 'manuale',
    aliquotaIva: 22,
    revenueAccount: 'Ricavi da servizi',
    atecoCode: '62.01.00',
  })

  const existing = [
    { recurringRuleId: ruleId, recurringPeriod: '2025-12' },
    ...result.map(item => item.invoice),
  ]
  assert.deepEqual(
    JSON.parse(JSON.stringify(context.getDueRecurringInvoices_([recurringRule()], existing, '2026-02-28'))),
    [],
  )
})

test('rispetta frequenza trimestrale, termine e massimo occorrenze', () => {
  const { context } = createContext()
  const rule = recurringRule({
    frequency: 'quarterly',
    issueDay: 15,
    startDate: '2025-12-20',
    endDate: '2026-06-15',
    maxOccurrences: 2,
  })
  const due = context.getDueRecurringInvoices_([rule], [], '2026-12-31')
  assert.deepEqual(JSON.parse(JSON.stringify(due.map(item => item.issueDate))), [
    '2026-03-15',
    '2026-06-15',
  ])
})

test('normalizza e valida regola ricorrente collegandola al cliente salvato', () => {
  const { context, spreadsheet } = createContext()
  const normalized = context.normalizeRecurringInvoiceRule_(recurringRule({
    defaultDiscount: undefined,
    frequency: 'annual',
    issueDay: 1,
    startDate: '2026-01-01',
  }), spreadsheet)
  const result = JSON.parse(JSON.stringify(normalized))

  assert.equal(result.cliente.id, clientId)
  assert.equal(result.frequency, 'annual')
  assert.equal(result.linee[0].discountPercent, 10)
  assert.throws(() => context.normalizeRecurringInvoiceRule_(
    recurringRule({ issueDay: 32 }),
    spreadsheet,
  ), /giorno di emissione/)
})

test('salva listino, sconto predefinito e note CRM nel JSON cliente', () => {
  const { context } = createContext()
  const normalized = JSON.parse(JSON.stringify(context.normalizeCustomer_({
    ...customer,
    defaultDiscount: { type: 'fixed', amountPerUnit: 5.25 },
    serviceRates: [{ serviceId: 'consulting', unitPrice: 120, hourlyRate: 80 }],
    crmNotes: 'Inviare il riepilogo a fine mese',
  })))

  assert.deepEqual(normalized.defaultDiscount, { type: 'fixed', amountPerUnit: 5.25 })
  assert.deepEqual(normalized.serviceRates, [{
    serviceId: 'consulting',
    unitPrice: 120,
    hourlyRate: 80,
  }])
  assert.equal(normalized.crmNotes, 'Inviare il riepilogo a fine mese')
  assert.throws(() => context.normalizeCustomer_({
    ...customer,
    defaultDiscount: { type: 'percent', value: 101 },
  }), /compreso tra 0 e 100/)
})

test('consente il recupero autenticato delle fatture di tutti gli esercizi per il CRM', () => {
  const { context } = createContext()
  const invoiceRows = [
    ['id-2025', '2025', '2025/0001', '2025-03-10', 'Cliente', 122, 'emessa', JSON.stringify({ id: 'id-2025', numero: '2025/0001', data: '2025-03-10' })],
    ['id-2026', '2026', '2026/0001', '2026-03-10', 'Cliente', 122, 'emessa', JSON.stringify({ id: 'id-2026', numero: '2026/0001', data: '2026-03-10' })],
    ['id-draft', '2026', '', '2026-03-10', 'Cliente', 122, 'bozza', JSON.stringify({ id: 'id-draft', numero: '', data: '2026-03-10' })],
  ]
  const sheet = {
    getLastRow: () => invoiceRows.length + 1,
    getRange: () => ({ getValues: () => invoiceRows }),
  }
  context.requireSession_ = token => {
    assert.equal(token, 'valid-session')
    return {}
  }
  context.getSpreadsheetForSession_ = () => ({ getSheetByName: () => sheet })

  const allInvoices = JSON.parse(JSON.stringify(context.getInvoices_('valid-session', 'all', 'entity-sheet')))
  const annualInvoices = JSON.parse(JSON.stringify(context.getInvoices_('valid-session', '2026', 'entity-sheet')))

  assert.deepEqual(allInvoices.map(invoice => invoice.id), ['id-2026', 'id-2025'])
  assert.deepEqual(annualInvoices.map(invoice => invoice.id), ['id-2026'])
})

test('emette solo su richiesta esplicita una bozza ricorrente manuale', () => {
  const { context } = createContext()
  const draft = {
    id: '55555555-5555-4555-8555-555555555555',
    clientId,
    ruleId,
    period: '2026-11',
    status: 'bozza',
    generationMode: 'draft',
    error: '',
    invoice: {
      id: '55555555-5555-4555-8555-555555555555',
      recurringRuleId: ruleId,
      recurringPeriod: '2026-11',
    },
  }
  const rows = [
    ['ID', 'Cliente_ID', 'Regola_ID', 'Periodo', 'Stato', 'Dettaglio JSON'],
    [draft.id, clientId, ruleId, draft.period, draft.status, JSON.stringify(draft)],
  ]
  const sheet = {
    getLastRow: () => rows.length,
    getRange(row, column, rowCount = 1, columnCount = 1) {
      return {
        getValues: () => rows.slice(row - 1, row - 1 + rowCount)
          .map(values => values.slice(column - 1, column - 1 + columnCount)),
        getValue: () => rows[row - 1][column - 1],
        setValues: values => values.forEach((value, index) => {
          rows[row - 1 + index] = value.slice()
        }),
      }
    },
    deleteRow: row => rows.splice(row - 1, 1),
  }
  const spreadsheet = { getSheetByName: () => sheet }
  context.requireSession_ = () => ({})
  context.getSpreadsheetForSession_ = () => spreadsheet
  context.getOrCreateSheet_ = () => sheet
  context.LockService = {
    getScriptLock: () => ({ waitLock() {}, releaseLock() {} }),
  }
  context.issueInvoice_ = (_token, invoice) => ({ ...invoice, numero: '2026/0001', stato: 'emessa' })

  const issued = JSON.parse(JSON.stringify(context.confirmRecurringInvoiceDraft_(
    'valid-session',
    draft.id,
    'entity-sheet',
  )))

  assert.equal(issued.stato, 'emessa')
  assert.equal(issued.recurringPeriod, '2026-11')
  assert.equal(rows.length, 1)
})

test('crea i fogli mancanti sulle entità esistenti senza riscrivere Clienti', () => {
  const { context } = createContext()
  const createdSheets = []
  const existingCustomers = {
    getLastRow: () => 2,
    getName: () => 'Clienti',
  }
  const spreadsheet = {
    getSheetByName: name => name === 'Clienti'
      ? existingCustomers
      : createdSheets.find(sheet => sheet.getName() === name) || null,
    insertSheet(name) {
      const sheet = {
        name,
        headers: [],
        frozenRows: 0,
        getName() { return this.name },
        getLastRow() { return 0 },
        getRange() {
          return {
            setValues(values) { sheet.headers = values; return this },
            setFontWeight() { return this },
          }
        },
        setFrozenRows(value) { this.frozenRows = value },
      }
      createdSheets.push(sheet)
      return sheet
    },
  }

  context.ensureEntityBillingSheets_(spreadsheet)

  assert.deepEqual(createdSheets.map(sheet => sheet.name), [
    'Abbonamenti_Ricorrenti',
    'Bozze_Fatture_Ricorrenti',
  ])
  assert.deepEqual(JSON.parse(JSON.stringify(createdSheets[0].headers)), [[
    'ID', 'Cliente_ID', 'Stato', 'Dettaglio JSON',
  ]])
  assert.deepEqual(JSON.parse(JSON.stringify(createdSheets[1].headers)), [[
    'ID', 'Cliente_ID', 'Regola_ID', 'Periodo', 'Stato', 'Dettaglio JSON',
  ]])
  assert.equal(existingCustomers.getLastRow(), 2)
})

test('esporta riepiloghi per periodo, incassi e movimenti in pagine documentali', () => {
  const { context } = createContext()
  const invoice = {
    id: '33333333-3333-4333-8333-333333333333',
    data: '2026-01-10',
    numero: '2026/0001',
    documentType: 'TD01',
    stato: 'emessa',
    cliente: { ragioneSociale: 'Cliente S.r.l.' },
    totali: { totale: 122, imponibile: 100 },
    payments: [{ data: '2026-01-20', importo: 30, conto: 'Banca c/c' }],
    pagamento: { incassata: false },
  }
  const invoiceSheet = {
    getLastRow: () => 2,
    getRange: () => ({
      getValues: () => [[
        invoice.id, '2026', invoice.numero, invoice.data, 'Cliente S.r.l.',
        122, 'emessa', JSON.stringify(invoice),
      ]],
    }),
  }
  const spreadsheet = { getSheetByName: () => invoiceSheet }
  const missingInvoiceId = '44444444-4444-4444-8444-444444444444'
  context.requireSession_ = token => {
    assert.equal(token, 'valid-session')
    return {}
  }
  context.getSpreadsheetForSession_ = () => spreadsheet
  context.getOrCreateSheet_ = () => invoiceSheet
  context.getTransactionHistory_ = (_token, throughYear, entity, spreadsheetId) => {
    assert.equal(throughYear, '2026')
    assert.equal(entity, 'business')
    assert.equal(spreadsheetId, 'entity-sheet')
    return {
      transactions: [
        { id: 'tx-in-range', data: '2026-01-20', movimenti: [] },
        { id: 'tx-outside', data: '2025-12-31', movimenti: [] },
      ],
    }
  }

  const result = JSON.parse(JSON.stringify(context.exportInvoiceDocuments_(
    'valid-session',
    { anno: '2026', invoiceIds: [invoice.id, missingInvoiceId], includePdf: false, includeXml: false },
    'entity-sheet',
  )))

  assert.deepEqual(result.summary, {
    invoiceCount: 1,
    issuedAmount: 122,
    taxableAmount: 100,
    collectedAmount: 30,
    outstandingAmount: 92,
  })
  assert.equal(result.payments.length, 1)
  assert.equal(result.transactions.length, 1)
  assert.equal(result.documents[0].invoice.id, invoice.id)
  assert.equal(result.pagination.nextOffset, null)
  assert.deepEqual(result.missingInvoiceIds, [missingInvoiceId])
})

test('recupera documenti Drive e segnala file mancanti, non leggibili o troppo grandi', () => {
  const { context } = createContext()
  context.DriveApp = {
    getFileById(id) {
      if (id === 'missing') throw new Error('not found')
      return {
        getId: () => id,
        getName: () => 'document.pdf',
        getSize: () => id === 'large' ? 1000001 : 7,
        getBlob: () => ({
          getContentType: () => 'application/pdf',
          getBytes: () => [1, 2, 3],
        }),
      }
    },
  }
  context.Utilities = { base64Encode: bytes => bytes.join(',') }

  assert.deepEqual(JSON.parse(JSON.stringify(context.getArchivedInvoiceFile_('file-id'))), {
    file: { id: 'file-id', name: 'document.pdf', mimeType: 'application/pdf', base64: '1,2,3' },
  })
  assert.deepEqual(JSON.parse(JSON.stringify(context.getArchivedInvoiceFile_(''))), { missing: true })
  assert.match(context.getArchivedInvoiceFile_('missing').error, /non leggibile/)
  assert.match(context.getArchivedInvoiceFile_('large').error, /1 MB/)
})
