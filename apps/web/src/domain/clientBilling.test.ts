import { describe, expect, it } from 'vitest'
import {
  applyClientPricingToLine,
  getClientHistory,
  getClientMetrics,
  getDueRecurringInvoices,
  resolveClientLinePricing,
  type ClientQuote,
  type RecurringInvoiceRule,
} from './clientBilling'
import {
  calculateInvoiceTotals,
  type InvoiceCustomer,
  type InvoiceDraft,
  type IssuedInvoice,
} from './invoicing'

const client: InvoiceCustomer = {
  id: 'client-1',
  ragioneSociale: 'Cliente S.r.l.',
  indirizzo: 'Via Roma 1',
  partitaIva: '12345678901',
  email: 'cliente@example.it',
  defaultDiscount: { type: 'percent', value: 10 },
  serviceRates: [
    { serviceId: 'consulting', unitPrice: 120, hourlyRate: 80 },
  ],
}

const recurringRule: RecurringInvoiceRule = {
  id: 'rule-1',
  clientId: 'client-1',
  cliente: client,
  frequency: 'monthly',
  issueDay: 15,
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
}

function issuedInvoice(options: {
  id: string
  clientId?: string
  data: string
  total: number
  taxable?: number
  documentType?: IssuedInvoice['documentType']
  payments?: IssuedInvoice['payments']
}): IssuedInvoice {
  const draft: InvoiceDraft = {
    id: options.id,
    data: options.data,
    documentType: options.documentType || 'TD01',
    revenueAccount: 'Ricavi da servizi',
    atecoCode: '62.01.00',
    regimeFiscale: 'RF01',
    bolloRiaddebitatoAlCliente: false,
    payments: options.payments || [],
    cliente: { ...client, id: options.clientId || 'client-1' },
    linee: [{ id: `${options.id}-line`, descrizione: 'Servizio', quantita: 1, prezzoUnitario: options.total }],
    aliquotaIva: 0,
    aliquotaCassa: 0,
    aliquotaRitenuta: 0,
    note: '',
    conti: recurringRule.conti,
  }
  return {
    ...draft,
    numero: options.id,
    stato: 'emessa',
    totali: {
      imponibile: options.taxable ?? options.total,
      cassa: 0,
      baseIva: options.taxable ?? options.total,
      iva: 0,
      ivaPerAliquota: [{ aliquota: 0, baseIva: options.total, iva: 0 }],
      ritenuta: 0,
      bollo: 0,
      totale: options.total,
    },
  }
}

describe('listini e sconti cliente', () => {
  it('applica la tariffa dedicata prima del catalogo e del prezzo manuale', () => {
    expect(resolveClientLinePricing(client, {
      serviceId: 'consulting',
      catalogPrice: 100,
      manualPrice: 90,
    })).toEqual({
      source: 'tariffa_cliente',
      baseUnitPrice: 120,
      netUnitPrice: 108,
      discountUnitAmount: 12,
      discount: { type: 'percent', value: 10 },
    })
  })

  it('usa la tariffa oraria, poi il catalogo e infine il prezzo manuale', () => {
    expect(resolveClientLinePricing(client, {
      serviceId: 'consulting',
      billingUnit: 'hour',
      catalogPrice: 100,
      manualPrice: 90,
    }).baseUnitPrice).toBe(80)
    expect(resolveClientLinePricing(client, {
      serviceId: 'other',
      catalogPrice: 100,
      manualPrice: 90,
    }).source).toBe('catalogo')
    expect(resolveClientLinePricing({ serviceRates: [] }, {
      serviceId: 'other',
      manualPrice: 90,
    }).source).toBe('manuale')
  })

  it('traccia prezzo base e sconto unitario fisso e consente di disattivare lo sconto cliente', () => {
    const line = applyClientPricingToLine(
      { id: 'line-1', descrizione: 'Servizio', quantita: 2, prezzoUnitario: 0 },
      { defaultDiscount: { type: 'fixed', amountPerUnit: 15 }, serviceRates: [] },
      { serviceId: 'service-1', catalogPrice: 100 },
    )
    expect(line).toMatchObject({
      prezzoBaseUnitario: 100,
      prezzoUnitario: 85,
      scontoUnitario: 15,
      originePrezzo: 'catalogo',
    })
    expect(resolveClientLinePricing(client, {
      serviceId: 'other',
      catalogPrice: 100,
      discount: null,
    })).toMatchObject({ netUnitPrice: 100, discountUnitAmount: 0 })
    expect(calculateInvoiceTotals({
      linee: [line],
      aliquotaIva: 22,
      aliquotaCassa: 0,
      aliquotaRitenuta: 0,
    }).imponibile).toBe(170)
  })

  it('rifiuta sconti percentuali e prezzi non validi', () => {
    expect(() => resolveClientLinePricing(client, {
      serviceId: 'other',
      catalogPrice: -1,
    })).toThrow(/importo non negativo/)
    expect(() => resolveClientLinePricing({
      defaultDiscount: { type: 'percent', value: 101 },
      serviceRates: [],
    }, { serviceId: 'other', manualPrice: 10 })).toThrow(/sconto non è valida/)
  })
})

describe('fatturazione ricorrente', () => {
  it('calcola scadenze mensili a cavallo d’anno, limita il giorno al mese e ignora periodi già presenti', () => {
    const rule = { ...recurringRule, issueDay: 31, startDate: '2025-12-01' }
    const due = getDueRecurringInvoices([rule], [
      { recurringRuleId: rule.id, recurringPeriod: '2025-12' },
    ], '2026-02-28')

    expect(due.map(({ period, issueDate }) => [period, issueDate])).toEqual([
      ['2026-01', '2026-01-31'],
      ['2026-02', '2026-02-28'],
    ])
    expect(due[0].invoice.linee[0]).toMatchObject({
      prezzoBaseUnitario: 100,
      prezzoUnitario: 90,
      scontoPercentuale: 10,
      scontoUnitario: 10,
    })
    expect(due[0].invoice).toMatchObject({
      recurringRuleId: rule.id,
      recurringPeriod: '2026-01',
      revenueAccount: 'Ricavi da servizi',
      atecoCode: '62.01.00',
    })
    expect(getDueRecurringInvoices([rule], [
      { recurringRuleId: rule.id, recurringPeriod: '2025-12' },
      ...due.map(({ invoice }) => invoice),
    ], '2026-02-28')).toEqual([])
  })

  it('gestisce frequenze trimestrali, salti di anno, data di inizio/fine e numero massimo di occorrenze', () => {
    const quarterly = {
      ...recurringRule,
      frequency: 'quarterly' as const,
      issueDay: 25,
      startDate: '2025-11-26',
      endDate: '2026-05-25',
      maxOccurrences: 2,
    }
    const due = getDueRecurringInvoices([quarterly], [], '2026-12-31')
    expect(due.map(({ issueDate }) => issueDate)).toEqual(['2026-02-25', '2026-05-25'])
  })

  it('mantiene le date di scadenza corrette per l’anno bisestile e ignora regole non attive', () => {
    const monthly = { ...recurringRule, issueDay: 31, startDate: '2024-01-01' }
    const due = getDueRecurringInvoices([
      monthly,
      { ...monthly, id: 'paused', status: 'paused' },
      { ...monthly, id: 'completed', status: 'completed' },
    ], [], '2024-03-31')

    expect(due.map(({ issueDate }) => issueDate)).toEqual(['2024-01-31', '2024-02-29', '2024-03-31'])
  })
})

describe('metriche e storico cliente', () => {
  const invoices = [
    issuedInvoice({
      id: 'invoice-2025',
      data: '2025-12-30',
      total: 122,
      taxable: 100,
      payments: [{ data: '2026-01-04', importo: 122, conto: 'Banca c/c' }],
    }),
    issuedInvoice({
      id: 'invoice-2026',
      data: '2026-01-10',
      total: 244,
      taxable: 200,
      payments: [{ data: '2026-01-20', importo: 50, conto: 'Banca c/c' }],
    }),
    issuedInvoice({ id: 'credit-note', data: '2026-02-01', total: 61, taxable: 50, documentType: 'TD04' }),
    issuedInvoice({ id: 'reverse-charge', data: '2026-02-01', total: 999, documentType: 'TD17' }),
    issuedInvoice({ id: 'other-client', clientId: 'client-2', data: '2026-02-01', total: 500 }),
  ]
  const quotes: ClientQuote[] = [
    { id: 'quote-draft', clientId: 'client-1', data: '2026-01-01', totale: 100, stato: 'draft' },
    { id: 'quote-sent', clientId: 'client-1', data: '2026-01-15', totale: 150, stato: 'sent' },
    { id: 'quote-accepted', clientId: 'client-1', data: '2026-01-16', totale: 200, stato: 'accepted' },
    { id: 'quote-converted', clientId: 'client-1', data: '2026-01-17', totale: 300, stato: 'converted' },
    { id: 'quote-other', clientId: 'client-2', data: '2026-01-18', totale: 400, stato: 'converted' },
  ]

  it('riepiloga ricavi netti, fatture, incassi, residui, giorni medi e conversioni', () => {
    expect(getClientMetrics('client-1', invoices, quotes, 2026)).toEqual({
      totalRevenue: 250,
      fiscalYearRevenue: 150,
      issuedInvoiceCount: 2,
      issuedInvoiceAmount: 366,
      collectedAmount: 172,
      outstandingAmount: 194,
      averageCollectionDays: 5,
      quotesSentCount: 3,
      quotesAcceptedCount: 2,
      quotesConvertedCount: 1,
      quoteConversionRate: 33.33,
    })
  })

  it('unifica preventivi, fatture e incassi in ordine cronologico', () => {
    expect(getClientHistory('client-1', invoices, quotes).map(({ type, id }) => [type, id])).toEqual([
      ['invoice', 'credit-note'],
      ['payment', 'invoice-2026-payment-0'],
      ['quote', 'quote-converted'],
      ['quote', 'quote-accepted'],
      ['quote', 'quote-sent'],
      ['invoice', 'invoice-2026'],
      ['payment', 'invoice-2025-payment-0'],
      ['quote', 'quote-draft'],
      ['invoice', 'invoice-2025'],
    ])
    expect(getClientHistory('client-1', invoices, quotes)[0].amount).toBe(-61)
  })
})
