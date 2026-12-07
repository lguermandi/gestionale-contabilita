import {
  getInvoicePaidAmount,
  getInvoiceRemainingAmount,
  type Client,
  type ClientDiscountRule,
  type InvoiceDraft,
  type InvoiceLine,
  type InvoicePayment,
  type IssuedInvoice,
} from './invoicing'

export type ClientBillingUnit = 'unit' | 'hour'
export type ClientPriceSource = 'tariffa_cliente' | 'catalogo' | 'manuale'

export interface ClientPricingOptions {
  serviceId: string
  billingUnit?: ClientBillingUnit
  catalogPrice?: number
  manualPrice?: number
  discount?: ClientDiscountRule | null
}

export interface ResolvedClientPrice {
  source: ClientPriceSource
  baseUnitPrice: number
  netUnitPrice: number
  discountUnitAmount: number
  discount?: ClientDiscountRule
}

const toCents = (amount: number) => Math.round((amount + Number.EPSILON) * 100)
const fromCents = (amount: number) => Number((amount / 100).toFixed(2))

function assertNonNegativeAmount(amount: number, label: string) {
  if (!Number.isFinite(amount) || amount < 0) {
    throw new RangeError(`${label} deve essere un importo non negativo.`)
  }
}

function discountInCents(baseCents: number, rule?: ClientDiscountRule) {
  if (!rule) return 0
  const discountValue = rule.type === 'percent' ? rule.value : rule.amountPerUnit
  if (!Number.isFinite(discountValue) || discountValue < 0
    || (rule.type === 'percent' && discountValue > 100)) {
    throw new RangeError('La regola di sconto non è valida.')
  }
  return rule.type === 'percent'
    ? Math.min(baseCents, Math.round(baseCents * discountValue / 100))
    : Math.min(baseCents, toCents(discountValue))
}

export function resolveClientLinePricing(
  client: Pick<Client, 'defaultDiscount' | 'serviceRates'>,
  options: ClientPricingOptions,
): ResolvedClientPrice {
  const billingUnit = options.billingUnit || 'unit'
  const matchingRate = client.serviceRates?.find((rate) => rate.serviceId === options.serviceId)
  const clientRate = matchingRate
    ? billingUnit === 'hour' ? matchingRate.hourlyRate : matchingRate.unitPrice
    : undefined

  let baseUnitPrice: number
  let source: ClientPriceSource
  if (clientRate !== undefined) {
    baseUnitPrice = clientRate
    source = 'tariffa_cliente'
  } else if (options.catalogPrice !== undefined) {
    baseUnitPrice = options.catalogPrice
    source = 'catalogo'
  } else if (options.manualPrice !== undefined) {
    baseUnitPrice = options.manualPrice
    source = 'manuale'
  } else {
    throw new RangeError('Indica una tariffa cliente, un prezzo di catalogo o un prezzo manuale.')
  }

  assertNonNegativeAmount(baseUnitPrice, 'Il prezzo unitario')
  const discount = options.discount === undefined ? client.defaultDiscount : options.discount || undefined
  const baseCents = toCents(baseUnitPrice)
  const appliedDiscountCents = discountInCents(baseCents, discount)

  return {
    source,
    baseUnitPrice: fromCents(baseCents),
    netUnitPrice: fromCents(baseCents - appliedDiscountCents),
    discountUnitAmount: fromCents(appliedDiscountCents),
    ...(discount ? { discount } : {}),
  }
}

export function applyClientPricingToLine<T extends InvoiceLine>(
  line: T,
  client: Pick<Client, 'defaultDiscount' | 'serviceRates'>,
  options: ClientPricingOptions,
): T {
  const pricing = resolveClientLinePricing(client, options)
  return {
    ...line,
    serviceId: options.serviceId,
    prezzoBaseUnitario: pricing.baseUnitPrice,
    prezzoUnitario: pricing.netUnitPrice,
    scontoPercentuale: pricing.discount?.type === 'percent' ? pricing.discount.value : undefined,
    scontoUnitario: pricing.discountUnitAmount || undefined,
    originePrezzo: pricing.source,
  }
}

export type RecurringFrequency = 'monthly' | 'quarterly' | 'semiannual' | 'annual'
export type RecurringInvoiceStatus = 'active' | 'paused' | 'completed'
export type RecurringGenerationMode = 'draft' | 'auto_issue'

export interface RecurringInvoiceLine {
  id: string
  descrizione: string
  quantita: number
  prezzoUnitario: number
  revenueAccount: string
  atecoCode: string
  vatRate: number
  discountPercent?: number
}

export interface RecurringInvoiceRule {
  id: string
  clientId: string
  cliente: Client
  frequency: RecurringFrequency
  issueDay: number
  startDate: string
  endDate?: string
  maxOccurrences?: number
  status: RecurringInvoiceStatus
  linee: RecurringInvoiceLine[]
  revenueAccount?: string
  atecoCode?: string
  regimeFiscale: string
  documentType?: InvoiceDraft['documentType']
  bolloRiaddebitatoAlCliente?: boolean
  marcaDaBollo?: InvoiceDraft['marcaDaBollo']
  aliquotaCassa?: number
  contributionType?: InvoiceDraft['contributionType']
  contributionCode?: string
  ritenutaAttiva?: boolean
  aliquotaRitenuta?: number
  note?: string
  conti: InvoiceDraft['conti']
  pagamento?: InvoiceDraft['pagamento']
  generationMode: RecurringGenerationMode
}

export interface DueRecurringInvoice {
  ruleId: string
  period: string
  issueDate: string
  generationMode: RecurringGenerationMode
  invoice: Omit<InvoiceDraft, 'id'>
}

const frequencyMonths: Record<RecurringFrequency, number> = {
  monthly: 1,
  quarterly: 3,
  semiannual: 6,
  annual: 12,
}

function parseIsoDate(value: string, label: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) throw new RangeError(`${label} non valida.`)
  const [year, month, day] = match.slice(1).map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.toISOString().slice(0, 10) !== value) throw new RangeError(`${label} non valida.`)
  return { year, month, day }
}

function isoDate(year: number, monthIndex: number, day: number) {
  const yearValue = Math.floor(year + monthIndex / 12)
  const normalizedMonth = ((monthIndex % 12) + 12) % 12
  const lastDay = new Date(Date.UTC(yearValue, normalizedMonth + 1, 0)).getUTCDate()
  return `${yearValue}-${String(normalizedMonth + 1).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`
}

function validateRecurringRule(rule: RecurringInvoiceRule) {
  if (!rule.id.trim() || !rule.clientId.trim()) throw new RangeError('La regola ricorrente deve avere ID e cliente.')
  if (!(rule.frequency in frequencyMonths)) throw new RangeError('La frequenza ricorrente non è valida.')
  if (!['draft', 'auto_issue'].includes(rule.generationMode)) {
    throw new RangeError('La modalità di generazione ricorrente non è valida.')
  }
  if (!Number.isInteger(rule.issueDay) || rule.issueDay < 1 || rule.issueDay > 31) {
    throw new RangeError('Il giorno di emissione deve essere compreso tra 1 e 31.')
  }
  parseIsoDate(rule.startDate, 'La data di inizio')
  if (rule.endDate) {
    parseIsoDate(rule.endDate, 'La data di fine')
    if (rule.endDate < rule.startDate) throw new RangeError('La data di fine precede la data di inizio.')
  }
  if (rule.maxOccurrences !== undefined
    && (!Number.isInteger(rule.maxOccurrences) || rule.maxOccurrences < 1)) {
    throw new RangeError('Il numero massimo di occorrenze deve essere un intero positivo.')
  }
  if (rule.linee.length < 1 || rule.linee.length > 100) {
    throw new RangeError('La regola ricorrente deve contenere da 1 a 100 righe.')
  }
  rule.linee.forEach((line) => {
    if (!line.id.trim() || !line.descrizione.trim() || !line.revenueAccount.trim() || !line.atecoCode.trim()) {
      throw new RangeError('Ogni riga ricorrente deve avere descrizione, conto ricavo e codice ATECO.')
    }
    assertNonNegativeAmount(line.prezzoUnitario, 'Il prezzo della riga')
    if (!Number.isFinite(line.quantita) || line.quantita <= 0) {
      throw new RangeError('La quantità delle righe ricorrenti deve essere maggiore di zero.')
    }
    if (!Number.isFinite(line.vatRate) || line.vatRate < 0 || line.vatRate > 100) {
      throw new RangeError('L’aliquota IVA della riga deve essere compresa tra 0 e 100.')
    }
    if (line.discountPercent !== undefined
      && (!Number.isFinite(line.discountPercent) || line.discountPercent < 0 || line.discountPercent > 100)) {
      throw new RangeError('Lo sconto della riga deve essere compreso tra 0 e 100%.')
    }
  })
}

function buildRecurringInvoiceDraft(
  rule: RecurringInvoiceRule,
  period: string,
  issueDate: string,
): Omit<InvoiceDraft, 'id'> {
  const lines: InvoiceLine[] = rule.linee.map((line) => {
    const discount = line.discountPercent === undefined
      ? undefined
      : { type: 'percent' as const, value: line.discountPercent }
    const baseCents = toCents(line.prezzoUnitario)
    const discountCents = discountInCents(baseCents, discount)
    return {
      id: line.id,
      descrizione: line.descrizione,
      quantita: line.quantita,
      prezzoBaseUnitario: fromCents(baseCents),
      prezzoUnitario: fromCents(baseCents - discountCents),
      scontoPercentuale: line.discountPercent,
      scontoUnitario: discountCents ? fromCents(discountCents) : undefined,
      originePrezzo: 'manuale',
      aliquotaIva: line.vatRate,
      revenueAccount: line.revenueAccount,
      atecoCode: line.atecoCode,
    }
  })
  const firstLine = rule.linee[0]

  return {
    data: issueDate,
    documentType: rule.documentType || 'TD01',
    revenueAccount: rule.revenueAccount || firstLine?.revenueAccount || rule.conti.ricavi,
    atecoCode: rule.atecoCode || firstLine?.atecoCode || '',
    regimeFiscale: rule.regimeFiscale,
    contributionType: rule.contributionType,
    contributionCode: rule.contributionCode,
    ritenutaAttiva: rule.ritenutaAttiva,
    bolloRiaddebitatoAlCliente: rule.bolloRiaddebitatoAlCliente || false,
    payments: [],
    recurringRuleId: rule.id,
    recurringPeriod: period,
    cliente: { ...rule.cliente, id: rule.clientId },
    linee: lines,
    aliquotaIva: firstLine?.vatRate || 0,
    aliquotaCassa: rule.aliquotaCassa || 0,
    aliquotaRitenuta: rule.aliquotaRitenuta || 0,
    note: rule.note || '',
    conti: { ...rule.conti },
    pagamento: rule.pagamento ? { ...rule.pagamento } : undefined,
    marcaDaBollo: rule.marcaDaBollo ? { ...rule.marcaDaBollo } : undefined,
  }
}

export function getDueRecurringInvoices(
  rules: readonly RecurringInvoiceRule[],
  existingInvoices: readonly Pick<InvoiceDraft, 'recurringRuleId' | 'recurringPeriod'>[],
  asOfDate: string | Date,
): DueRecurringInvoice[] {
  const asOf = asOfDate instanceof Date
    ? Number.isNaN(asOfDate.getTime())
      ? (() => { throw new RangeError('La data di riferimento non è valida.') })()
      : asOfDate.toISOString().slice(0, 10)
    : asOfDate
  const { year: asOfYear, month: asOfMonth } = parseIsoDate(asOf, 'La data di riferimento')
  const existing = new Set(existingInvoices.map((invoice) => (
    invoice.recurringRuleId && invoice.recurringPeriod
      ? `${invoice.recurringRuleId}|${invoice.recurringPeriod}`
      : ''
  )))
  const due: DueRecurringInvoice[] = []

  rules.forEach((rule) => {
    if (rule.status !== 'active') return
    validateRecurringRule(rule)
    const start = parseIsoDate(rule.startDate, 'La data di inizio')
    const interval = frequencyMonths[rule.frequency]
    const startMonthIndex = start.year * 12 + start.month - 1
    const finalMonthIndex = asOfYear * 12 + asOfMonth - 1
    const lastInterval = Math.floor((finalMonthIndex - startMonthIndex) / interval)
    let occurrenceCount = 0

    for (let index = 0; index <= lastInterval; index += 1) {
      const monthIndex = start.month - 1 + index * interval
      const issueYear = start.year + Math.floor(monthIndex / 12)
      const normalizedMonth = monthIndex % 12
      const issueDate = isoDate(issueYear, normalizedMonth, rule.issueDay)
      if (issueDate < rule.startDate) continue
      if (rule.endDate && issueDate > rule.endDate) break
      occurrenceCount += 1
      if (rule.maxOccurrences !== undefined && occurrenceCount > rule.maxOccurrences) break
      if (issueDate > asOf) continue

      const period = issueDate.slice(0, 7)
      if (existing.has(`${rule.id}|${period}`)) continue
      due.push({
        ruleId: rule.id,
        period,
        issueDate,
        generationMode: rule.generationMode,
        invoice: buildRecurringInvoiceDraft(rule, period, issueDate),
      })
    }
  })

  return due.sort((left, right) => left.issueDate.localeCompare(right.issueDate)
    || left.ruleId.localeCompare(right.ruleId))
}

export type ClientQuoteStatus = 'draft' | 'sent' | 'accepted' | 'converted' | 'rejected'

export interface ClientQuote {
  id: string
  clientId: string
  data: string
  totale: number
  stato: ClientQuoteStatus
}

export interface ClientMetrics {
  totalRevenue: number
  fiscalYearRevenue: number
  issuedInvoiceCount: number
  issuedInvoiceAmount: number
  collectedAmount: number
  outstandingAmount: number
  averageCollectionDays: number | null
  quotesSentCount: number
  quotesAcceptedCount: number
  quotesConvertedCount: number
  quoteConversionRate: number
}

function isIncomingInvoice(invoice: IssuedInvoice) {
  return ['TD16', 'TD17', 'TD18', 'TD19'].includes(invoice.documentType)
}

function isCreditNote(invoice: IssuedInvoice) {
  return invoice.documentType === 'TD04'
}

function isRevenueInvoice(invoice: IssuedInvoice) {
  return !isIncomingInvoice(invoice) && !isCreditNote(invoice)
}

function invoiceSettlementDate(invoice: IssuedInvoice) {
  const totalCents = toCents(invoice.totali.totale)
  if (totalCents <= 0 || getInvoicePaidAmount(invoice) < totalCents / 100) return undefined
  let paidCents = 0
  const payments = [...invoice.payments]
    .filter((payment) => /^\d{4}-\d{2}-\d{2}$/.test(payment.data))
    .sort((left, right) => left.data.localeCompare(right.data))
  for (const payment of payments) {
    paidCents += Math.max(0, toCents(payment.importo))
    if (paidCents >= totalCents) return payment.data
  }
  return undefined
}

function daysBetween(start: string, end: string) {
  const startDate = new Date(`${start}T00:00:00.000Z`)
  const endDate = new Date(`${end}T00:00:00.000Z`)
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) return undefined
  return (endDate.getTime() - startDate.getTime()) / 86_400_000
}

export function getClientMetrics(
  clientId: string,
  invoices: readonly IssuedInvoice[],
  quotes: readonly ClientQuote[],
  fiscalYear: number,
): ClientMetrics {
  const clientInvoices = invoices.filter((invoice) => invoice.cliente.id === clientId)
  const salesInvoices = clientInvoices.filter(isRevenueInvoice)
  const creditNotes = clientInvoices.filter(isCreditNote)
  const taxableRevenue = (items: readonly IssuedInvoice[]) => (
    items.reduce((total, invoice) => total + toCents(invoice.totali.imponibile), 0)
  )
  const issuedCents = salesInvoices.reduce((total, invoice) => total + toCents(invoice.totali.totale), 0)
  const revenueCents = taxableRevenue(salesInvoices)
  const creditedCents = taxableRevenue(creditNotes)
  const yearIssuedCents = taxableRevenue(salesInvoices.filter((invoice) => invoice.data.slice(0, 4) === String(fiscalYear)))
  const yearCreditedCents = taxableRevenue(creditNotes.filter((invoice) => invoice.data.slice(0, 4) === String(fiscalYear)))
  const collectedCents = salesInvoices.reduce((total, invoice) => (
    total + Math.min(toCents(invoice.totali.totale), toCents(getInvoicePaidAmount(invoice)))
  ), 0)
  const outstandingCents = salesInvoices.reduce((total, invoice) => (
    total + toCents(getInvoiceRemainingAmount(invoice))
  ), 0)
  const collectionDays = salesInvoices.flatMap((invoice) => {
    const settlementDate = invoiceSettlementDate(invoice)
    const days = settlementDate ? daysBetween(invoice.data, settlementDate) : undefined
    return days !== undefined && days >= 0 ? [days] : []
  })
  const clientQuotes = quotes.filter((quote) => quote.clientId === clientId)
  const sentQuotes = clientQuotes.filter((quote) => quote.stato !== 'draft')
  const acceptedQuotes = clientQuotes.filter((quote) => ['accepted', 'converted'].includes(quote.stato))
  const convertedQuotes = clientQuotes.filter((quote) => quote.stato === 'converted')

  return {
    totalRevenue: fromCents(revenueCents - creditedCents),
    fiscalYearRevenue: fromCents(yearIssuedCents - yearCreditedCents),
    issuedInvoiceCount: salesInvoices.length,
    issuedInvoiceAmount: fromCents(issuedCents),
    collectedAmount: fromCents(collectedCents),
    outstandingAmount: fromCents(outstandingCents),
    averageCollectionDays: collectionDays.length
      ? collectionDays.reduce((sum, days) => sum + days, 0) / collectionDays.length
      : null,
    quotesSentCount: sentQuotes.length,
    quotesAcceptedCount: acceptedQuotes.length,
    quotesConvertedCount: convertedQuotes.length,
    quoteConversionRate: sentQuotes.length
      ? Number((convertedQuotes.length / sentQuotes.length * 100).toFixed(2))
      : 0,
  }
}

export interface ClientHistoryEntry {
  id: string
  date: string
  type: 'quote' | 'invoice' | 'payment'
  amount: number
  description: string
  status?: string
  relatedInvoiceId?: string
}

export function getClientHistory(
  clientId: string,
  invoices: readonly IssuedInvoice[],
  quotes: readonly ClientQuote[],
): ClientHistoryEntry[] {
  const history: ClientHistoryEntry[] = []
  invoices.filter((invoice) => invoice.cliente.id === clientId && !isIncomingInvoice(invoice)).forEach((invoice) => {
    const creditNote = isCreditNote(invoice)
    history.push({
      id: invoice.id,
      date: invoice.data,
      type: 'invoice',
      amount: fromCents(toCents(invoice.totali.totale) * (creditNote ? -1 : 1)),
      description: `${creditNote ? 'Nota di credito' : 'Fattura'} ${invoice.numero}`,
      status: invoice.stato,
    })
    invoice.payments.forEach((payment: InvoicePayment, index) => {
      history.push({
        id: payment.linkedTransactionId || `${invoice.id}-payment-${index}`,
        date: payment.data,
        type: 'payment',
        amount: fromCents(toCents(payment.importo)),
        description: `Incasso fattura ${invoice.numero}`,
        relatedInvoiceId: invoice.id,
      })
    })
  })
  quotes.filter((quote) => quote.clientId === clientId).forEach((quote) => {
    history.push({
      id: quote.id,
      date: quote.data,
      type: 'quote',
      amount: fromCents(toCents(quote.totale)),
      description: `Preventivo ${quote.id}`,
      status: quote.stato,
    })
  })
  return history.sort((left, right) => right.date.localeCompare(left.date)
    || left.type.localeCompare(right.type)
    || left.id.localeCompare(right.id))
}
