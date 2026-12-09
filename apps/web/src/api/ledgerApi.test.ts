import { afterEach, describe, expect, it, vi } from 'vitest'
import { archiveInvoice, confirmPasswordReset, confirmRecurringInvoiceDraft, createAccountingEntity, deleteAccountingModuleRecord, deleteRecurringInvoiceDraft, deleteRecurringInvoiceRule, fetchAccountingAuditLog, fetchAccountingClosureRecords, fetchAccountingLockConfig, fetchAccountingModuleRecords, fetchAllExpenses, fetchAllInvoices, fetchChartOfAccounts, fetchCreditNotes, fetchCustomers, fetchDueRecurringInvoices, fetchEntities, fetchExpenses, fetchInvoiceExportPage, fetchInvoices, fetchRecurringInvoiceDrafts, fetchRecurringInvoiceRules, fetchSuppliers, fetchTransactionHistory, fetchTransactions, getWorkspaceSetupStatus, initializeWorkspace, issueCreditNote, issueExpense, issueInvoice, loginToGas, logoutFromGas, registerDocumentPayment, requestPasswordReset, runRecurringInvoices, saveAccountingClosureRecord, saveAccountingLockConfig, saveAccountingModuleRecord, saveCustomer, saveRecurringInvoiceRule, saveSupplier, saveTransaction } from './ledgerApi'
import type { LedgerTransaction } from '../domain/accounting'
import type { RecurringInvoiceRule } from '../domain/clientBilling'
import type { CreditNoteDraft, InvoiceCustomer, InvoiceDraft } from '../domain/invoicing'
import type { ExpenseDraft } from '../domain/expenses'

const transaction: LedgerTransaction = {
  id: '00000000-0000-4000-8000-000000000001',
  data: '2026-11-10',
  totale: 10,
  movimenti: [
    { conto: 'Cassa', descrizione: 'Test', gestione: '', dare: 10, avere: 0 },
    { conto: 'Ricavi', descrizione: 'Test', gestione: '', dare: 0, avere: 10 },
  ],
}

const invoice: InvoiceDraft = {
  id: '00000000-0000-4000-8000-000000000002',
  data: '2026-11-10',
  documentType: 'TD01',
  bolloRiaddebitatoAlCliente: false,
  payments: [],
  cliente: { ragioneSociale: 'Cliente', indirizzo: '', partitaIva: '12345678901', email: '' },
  linee: [{ id: 'line-1', descrizione: 'Servizio', quantita: 1, prezzoUnitario: 10 }],
  aliquotaIva: 22,
  aliquotaCassa: 0,
  aliquotaRitenuta: 0,
  note: '',
  conti: { clienti: 'Crediti', ricavi: 'Ricavi', iva: 'IVA', ritenute: 'Ritenute', cassa: 'Cassa', gestione: 'Tipica' },
}
const issuedInvoice = {
  ...invoice,
  numero: '2026/0001',
  stato: 'emessa' as const,
  totali: { imponibile: 10, cassa: 0, baseIva: 10, iva: 2.2, ivaPerAliquota: [], ritenuta: 0, bollo: 0, totale: 12.2 },
}
const customer: InvoiceCustomer = {
  id: '00000000-0000-4000-8000-000000000003',
  ragioneSociale: 'Cliente',
  indirizzo: 'Via Roma 1',
  partitaIva: '12345678901',
  codiceFiscale: '',
  email: 'cliente@example.it',
  nazione: 'Italia',
  tipologia: 'Società',
  cap: '00100',
  comune: 'Roma',
  telefono: '061234567',
}
const creditNote: CreditNoteDraft = {
  id: '00000000-0000-4000-8000-000000000004',
  data: '2026-11-10',
  fatturaId: '00000000-0000-4000-8000-000000000002',
  importo: 5,
  note: 'Storno parziale',
}
const expense: ExpenseDraft = {
  id: '00000000-0000-4000-8000-000000000005',
  tipo: 'fattura',
  data: '2026-11-10',
  numeroDocumento: 'FT-1',
  fornitore: customer,
  descrizione: 'Materiale',
  righe: [{ id: 'expense-line-1', conto: 'Costi', imponibile: 10, aliquotaIva: 22 }],
  conti: { ivaCredito: 'IVA a credito', fornitori: 'Debiti v/fornitori', gestione: 'Tipica' },
  note: '',
}

describe('client API GAS', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('normalizza le nuove proprietà mancanti nelle fatture legacy restituite da GAS', async () => {
    const legacyInvoice = {
      ...invoice,
      documentType: undefined,
      payments: undefined,
      bolloRiaddebitatoAlCliente: undefined,
      tipoDocumento: 'TD17' as const,
      marcaDaBollo: { addebitata: true, importo: 2, identificativo: '' },
      numero: '2026/0001',
      stato: 'emessa' as const,
      totali: { imponibile: 10, cassa: 0, baseIva: 10, iva: 2.2, ivaPerAliquota: [], ritenuta: 0, bollo: 0, totale: 12.2 },
    }
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(
      JSON.stringify({ status: 200, data: [legacyInvoice] }),
      { headers: { 'Content-Type': 'application/json' } },
    ))
    vi.stubGlobal('fetch', fetchMock)

    const [result] = await fetchInvoices(2026, 'sessione')

    expect(result).toMatchObject({
      documentType: 'TD17',
      revenueAccount: invoice.conti.ricavi,
      ritenutaAttiva: false,
      payments: [],
      bolloRiaddebitatoAlCliente: true,
    })
  })

  it('invia il pagamento collegato al documento all’endpoint GAS', async () => {
    const payment = {
      data: '2026-11-20',
      importo: 5,
      conto: 'Banca c/c',
      linkedTransactionId: '00000000-0000-4000-8000-000000000006',
    }
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(
      JSON.stringify({ status: 200, data: { payment, duplicate: false, remaining: 7.2 } }),
      { headers: { 'Content-Type': 'application/json' } },
    ))
    vi.stubGlobal('fetch', fetchMock)

    await registerDocumentPayment(
      'sessione',
      'invoice',
      '00000000-0000-4000-8000-000000000002',
      payment,
      'entity-spreadsheet',
    )

    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({
      action: 'registerDocumentPayment',
      token: 'sessione',
      documentType: 'invoice',
      documentId: '00000000-0000-4000-8000-000000000002',
      payment,
      spreadsheetId: 'entity-spreadsheet',
    })
  })

  it('espone i moduli contabili, le chiusure, il lock date e gli sblocchi amministrativi', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => new Response(
      JSON.stringify({ status: 200, data: [] }),
      { headers: { 'Content-Type': 'application/json' } },
    ))
    vi.stubGlobal('fetch', fetchMock)
    const record = { id: '00000000-0000-4000-8000-000000000008', stato: 'attivo' }
    const config = { lockedUntilDate: '2026-03-31', lockedPeriods: ['2026-05'], lockedYears: [2025] }
    const closure = { id: record.id, esercizio: 2025, stato: 'chiusa' as const }
    const unlock = { motivazione: 'Rettifica autorizzata' }

    await fetchAccountingModuleRecords('sessione', 'Cespiti_Ammortamenti', 'entity-sheet')
    await saveAccountingModuleRecord('sessione', 'Cespiti_Ammortamenti', record, 'entity-sheet')
    await deleteAccountingModuleRecord('sessione', 'Cespiti_Ammortamenti', record.id, 'entity-sheet')
    await fetchAccountingLockConfig('sessione', 'entity-sheet')
    await saveAccountingLockConfig('sessione', config, 'entity-sheet')
    await fetchAccountingClosureRecords('sessione', 'entity-sheet')
    await saveAccountingClosureRecord('sessione', closure, 'entity-sheet')
    await fetchAccountingAuditLog('sessione', 'entity-sheet')
    await fetchAllExpenses('sessione', 'entity-sheet')
    await saveTransaction('sessione', transaction, 'business', 'entity-sheet', unlock)
    await registerDocumentPayment(
      'sessione',
      'invoice',
      issuedInvoice.id,
      { data: '2026-11-20', importo: 5, conto: 'Banca c/c', linkedTransactionId: record.id },
      'entity-sheet',
      unlock,
    )

    const payloads = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>)
    expect(payloads.map((payload) => payload.action)).toEqual([
      'getAccountingModuleRecords',
      'saveAccountingModuleRecord',
      'deleteAccountingModuleRecord',
      'getAccountingLockConfig',
      'saveAccountingLockConfig',
      'getAccountingClosureRecords',
      'saveAccountingClosureRecord',
      'getAccountingAuditLog',
      'getExpenses',
      'appendTransaction',
      'registerDocumentPayment',
    ])
    expect(payloads[0]).toMatchObject({ module: 'Cespiti_Ammortamenti', spreadsheetId: 'entity-sheet' })
    expect(payloads[1]).toMatchObject({ record, spreadsheetId: 'entity-sheet' })
    expect(payloads[4]).toMatchObject({ config, spreadsheetId: 'entity-sheet' })
    expect(payloads[6]).toMatchObject({ record: closure, spreadsheetId: 'entity-sheet' })
    expect(payloads[8]).toMatchObject({ anno: 'all', spreadsheetId: 'entity-sheet' })
    expect(payloads[9]).toMatchObject({ administrativeUnlock: unlock })
    expect(payloads[10]).toMatchObject({ administrativeUnlock: unlock })
  })

  it('espone gli endpoint di ricorrenza e il recupero fatture completo per il CRM', async () => {
    const rule: RecurringInvoiceRule = {
      id: '00000000-0000-4000-8000-000000000007',
      clientId: String(customer.id),
      cliente: customer,
      frequency: 'monthly',
      issueDay: 15,
      startDate: '2026-11-01',
      status: 'active',
      linee: [{
        id: 'recurring-line',
        descrizione: 'Assistenza',
        quantita: 1,
        prezzoUnitario: 100,
        revenueAccount: 'Ricavi',
        atecoCode: '62.01.00',
        vatRate: 22,
      }],
      regimeFiscale: 'RF01',
      conti: invoice.conti,
      generationMode: 'draft',
    }
    const runResult = { createdDrafts: [], issuedInvoices: [], errors: [] }
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (_input, init) => {
      const payload = JSON.parse(String(init?.body)) as { action?: string; rule?: unknown }
      const data = payload.action === 'saveRecurringInvoiceRule'
        ? payload.rule
        : payload.action === 'deleteRecurringInvoiceRule'
          ? { deleted: true, id: rule.id }
          : payload.action === 'runRecurringInvoices'
            ? runResult
            : payload.action === 'deleteRecurringInvoiceDraft'
              ? { deleted: true, id: invoice.id, skippedPeriod: '2026-11' }
              : payload.action === 'confirmRecurringInvoiceDraft'
                ? issuedInvoice
                : []
      return new Response(JSON.stringify({ status: 200, data }), {
        headers: { 'Content-Type': 'application/json' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    await fetchAllInvoices('sessione', 'entity-sheet')
    await fetchRecurringInvoiceRules('sessione', 'entity-sheet')
    await saveRecurringInvoiceRule('sessione', rule, 'entity-sheet')
    await deleteRecurringInvoiceRule('sessione', rule.id, 'entity-sheet')
    await fetchDueRecurringInvoices('sessione', '2026-11-30', 'entity-sheet')
    await runRecurringInvoices('sessione', '2026-11-30', 'entity-sheet')
    await fetchRecurringInvoiceDrafts('sessione', 'entity-sheet')
    await deleteRecurringInvoiceDraft('sessione', invoice.id, 'entity-sheet')
    await confirmRecurringInvoiceDraft('sessione', invoice.id, 'entity-sheet')

    const payloads = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>)
    expect(payloads.map((payload) => payload.action)).toEqual([
      'getInvoices',
      'getRecurringInvoiceRules',
      'saveRecurringInvoiceRule',
      'deleteRecurringInvoiceRule',
      'getDueRecurringInvoices',
      'runRecurringInvoices',
      'getRecurringInvoiceDrafts',
      'deleteRecurringInvoiceDraft',
      'confirmRecurringInvoiceDraft',
    ])
    expect(payloads[0]).toMatchObject({ anno: 'all', spreadsheetId: 'entity-sheet' })
    expect(payloads[2]).toMatchObject({ rule, spreadsheetId: 'entity-sheet' })
    expect(payloads[5]).toMatchObject({ asOfDate: '2026-11-30', confirmAutoIssue: false })
    expect(runResult).toEqual({ createdDrafts: [], issuedInvoices: [], errors: [] })
  })

  it('invia ogni operazione come JSON text/plain direttamente a GAS', async () => {
    const spreadsheetId = 'entity-spreadsheet-123'
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (_input, init) => {
      const payload = JSON.parse(String(init?.body)) as { action?: string }
      const data = payload.action === 'getInvoices'
        ? []
        : payload.action === 'getChartOfAccounts'
          ? [{ codice: '4.01.01', descrizione: 'Ricavi da servizi', tipo: 'Ricavo', gestione: 'Tipica', attivo: true }]
        : payload.action === 'issueInvoice' || payload.action === 'archiveInvoice'
          ? issuedInvoice
          : { token: 'sessione', expiresIn: 2592000, setupRequired: false }
      return new Response(JSON.stringify({ status: 200, data }), {
        headers: { 'Content-Type': 'application/json' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    await loginToGas('utente', 'password')
    await getWorkspaceSetupStatus('sessione')
    await initializeWorkspace('sessione', 'workspace-root-id')
    await fetchEntities('sessione')
    await createAccountingEntity('sessione', {
      nome: 'Azienda 1',
      tipo: 'Azienda',
      codiceFiscale: '',
      partitaIva: '12345678901',
      regime: '',
    })
    await fetchTransactions(2026, 'sessione', 'private', spreadsheetId)
    await fetchTransactionHistory(2025, 'sessione', 'private', spreadsheetId)
    await saveTransaction('sessione', transaction, 'business', spreadsheetId)
    await fetchInvoices(2026, 'sessione', spreadsheetId)
    await fetchCustomers('sessione', spreadsheetId)
    await saveCustomer('sessione', customer, spreadsheetId)
    await fetchCreditNotes(2026, 'sessione', spreadsheetId)
    await issueCreditNote('sessione', creditNote, spreadsheetId)
    await fetchSuppliers('sessione', spreadsheetId)
    await saveSupplier('sessione', customer, spreadsheetId)
    await fetchExpenses(2026, 'sessione', spreadsheetId)
    await issueExpense('sessione', expense, spreadsheetId)
    await issueInvoice('sessione', invoice, spreadsheetId)
    await archiveInvoice('sessione', {
      ...invoice,
      numero: '2026/0001',
      stato: 'emessa',
      totali: { imponibile: 100, cassa: 0, baseIva: 100, iva: 22, ivaPerAliquota: [], ritenuta: 0, bollo: 0, totale: 122 },
    }, 'cGRm', '<?xml version="1.0"?><p:FatturaElettronica/>', spreadsheetId)
    await fetchChartOfAccounts('sessione', spreadsheetId)
    await logoutFromGas('sessione')

    expect(fetchMock).toHaveBeenCalledTimes(21)
    for (const [url, init] of fetchMock.mock.calls) {
      expect(url).toBe('https://script.google.com/macros/s/AKfycbzmqAJU81mMCeIFO0GJboYijh_mHQf_zY73MsBj-YrJwiAoYo97nMb0qkHYkT9ZPi0dIQ/exec')
      expect(init?.method).toBe('POST')
      expect(init?.mode).toBe('cors')
      expect(init?.headers).toEqual({ 'Content-Type': 'text/plain;charset=utf-8' })
    }

    const payloads = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>)
    expect(payloads.map((payload) => payload.action)).toEqual([
      'login',
      'getWorkspaceSetupStatus',
      'initializeWorkspace',
      'getEntities',
      'createNewEntity',
      'getTransactions',
      'getTransactionHistory',
      'appendTransaction',
      'getInvoices',
      'getCustomers',
      'saveCustomer',
      'getCreditNotes',
      'issueCreditNote',
      'getSuppliers',
      'saveSupplier',
      'getExpenses',
      'issueExpense',
      'issueInvoice',
      'archiveInvoice',
      'getChartOfAccounts',
      'logout',
    ])
    expect(payloads[1]).toMatchObject({ token: 'sessione' })
    expect(payloads[2]).toMatchObject({ token: 'sessione', workspaceFolder: 'workspace-root-id' })
    expect(payloads[4]).toMatchObject({ token: 'sessione', datiEntita: { nome: 'Azienda 1', tipo: 'Azienda' } })
    expect(payloads[5]).toMatchObject({ anno: 2026, token: 'sessione', entity: 'private', spreadsheetId })
    expect(payloads[6]).toMatchObject({ anno: 2025, token: 'sessione', entity: 'private', spreadsheetId })
    expect(payloads[7]).toMatchObject({ token: 'sessione', transaction, entity: 'business', spreadsheetId })
    expect(payloads[8]).toMatchObject({ anno: 2026, token: 'sessione', spreadsheetId })
    expect(payloads[9]).toMatchObject({ token: 'sessione', spreadsheetId })
    expect(payloads[10]).toMatchObject({ token: 'sessione', customer, spreadsheetId })
    expect(payloads[11]).toMatchObject({ token: 'sessione', anno: 2026, spreadsheetId })
    expect(payloads[12]).toMatchObject({ token: 'sessione', creditNote, spreadsheetId })
    expect(payloads[13]).toMatchObject({ token: 'sessione', spreadsheetId })
    expect(payloads[14]).toMatchObject({ token: 'sessione', supplier: customer, spreadsheetId })
    expect(payloads[15]).toMatchObject({ token: 'sessione', anno: 2026, spreadsheetId })
    expect(payloads[16]).toMatchObject({ token: 'sessione', expense, spreadsheetId })
    expect(payloads[17]).toMatchObject({ token: 'sessione', invoice, spreadsheetId })
    expect(payloads[18]).toMatchObject({ token: 'sessione' })
    expect(payloads[19]).toMatchObject({ action: 'getChartOfAccounts', token: 'sessione', spreadsheetId })
  })

  it('richiede una pagina di documenti archiviati con filtri e paginazione al servizio GAS', async () => {
    const exportPage = {
      documents: [{ invoice: issuedInvoice, pdf: null, xml: null, missing: ['pdf', 'xml'], errors: [] }],
      payments: [],
      transactions: [transaction],
      summary: { invoiceCount: 1, issuedAmount: 12.2, taxableAmount: 10, collectedAmount: 0, outstandingAmount: 12.2 },
      pagination: { offset: 10, limit: 10, totalDocuments: 11, nextOffset: null },
      missingInvoiceIds: [],
    }
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(
      JSON.stringify({ status: 200, data: exportPage }),
      { headers: { 'Content-Type': 'application/json' } },
    ))
    vi.stubGlobal('fetch', fetchMock)
    const options = {
      dataDa: '2026-01-01',
      dataA: '2026-03-31',
      offset: 10,
      limit: 10,
      includePdf: true,
      includeXml: true,
      entity: 'business' as const,
    }

    await expect(fetchInvoiceExportPage('sessione', options, 'entity-sheet')).resolves.toEqual(exportPage)
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({
      action: 'exportInvoiceDocuments',
      token: 'sessione',
      options,
      spreadsheetId: 'entity-sheet',
    })
  })

  it('propaga gli errori applicativi restituiti da GAS', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ status: 401, error: 'SESSION_EXPIRED' }), {
        headers: { 'Content-Type': 'application/json' },
      }),
    ))

    await expect(loginToGas('utente', 'password')).rejects.toThrow('SESSION_EXPIRED')
  })

  it('collega login, richiesta reset neutra e conferma reset alle azioni GAS corrette', async () => {
    const user = {
      userId: 'user-1',
      username: 'mario',
      fullName: 'Mario Rossi',
      email: 'mario@example.it',
      taxCode: 'RSSMRA80A01H501U',
    }
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (_input, init) => {
      const payload = JSON.parse(String(init?.body)) as { action?: string }
      const data = payload.action === 'login'
        ? { token: 'sessione', expiresIn: 3600, setupRequired: false, user }
        : payload.action === 'confirmPasswordReset'
          ? { reset: true }
          : { requested: true }
      return new Response(JSON.stringify({ status: 200, data }), {
        headers: { 'Content-Type': 'application/json' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(loginToGas('mario@example.it', 'Password!123')).resolves.toMatchObject({ user })
    await expect(requestPasswordReset('mario@example.it')).resolves.toEqual({ requested: true })
    await expect(confirmPasswordReset('token-di-reset', 'NuovaPassword!123')).resolves.toEqual({ reset: true })

    const payloads = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>)
    expect(payloads).toEqual([
      { action: 'login', username: 'mario@example.it', password: 'Password!123' },
      { action: 'requestPasswordReset', identifier: 'mario@example.it' },
      { action: 'confirmPasswordReset', token: 'token-di-reset', newPassword: 'NuovaPassword!123' },
    ])
  })
})
