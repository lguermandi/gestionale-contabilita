import type { IssuedExpense } from './expenses'
import type { IssuedInvoice } from './invoicing'

export type DueDirection = 'attiva' | 'passiva'
export type AgingBand = '0-30' | '31-60' | '61-90' | '>90'

export interface OpenDueItem {
  id: string
  direzione: DueDirection
  descrizione: string
  dataScadenza: string
  importoTotale: number
  importoPagato: number
  residuoAperto: number
  giorniRitardo: number
  fasciaAging: AgingBand | null
}

export interface AgingTotals {
  nonScaduto: number
  '0-30': number
  '31-60': number
  '61-90': number
  '>90': number
}

export type ReceivableDocument = Pick<
  IssuedInvoice,
  'id' | 'documentType' | 'numero' | 'cliente' | 'totali' | 'payments' | 'pagamento'
>
export type PayableDocument = Pick<
  IssuedExpense,
  'id' | 'tipoDocumento' | 'numeroDocumento' | 'fornitore' | 'totale' | 'dataScadenza' | 'payments'
>

interface Payment {
  data: string
  importo: number
}

interface DueDocument {
  id: string
  dataScadenza?: string
  importoTotale: number
  descrizione: string
  pagamenti?: Payment[]
}

const cents = (amount: number) => Math.round((amount + Number.EPSILON) * 100)
const euro = (amount: number) => Number((amount / 100).toFixed(2))

export function buildReceivablesSchedule(
  invoices: ReceivableDocument[],
  asOfDate = new Date().toISOString().slice(0, 10),
): OpenDueItem[] {
  validateDate(asOfDate)
  return buildOpenItems(invoices
    .filter((invoice) => invoice.documentType !== 'TD04'
      && !['TD16', 'TD17', 'TD18', 'TD19'].includes(invoice.documentType))
    .map((invoice) => ({
      id: invoice.id,
      dataScadenza: invoice.pagamento?.scadenza,
      importoTotale: invoice.totali.totale,
      descrizione: `Fattura ${invoice.numero} - ${invoice.cliente.ragioneSociale}`,
      pagamenti: invoice.payments,
    })), 'attiva', asOfDate)
}

export function buildPayablesSchedule(
  expenses: PayableDocument[],
  asOfDate = new Date().toISOString().slice(0, 10),
): OpenDueItem[] {
  validateDate(asOfDate)
  return buildOpenItems(expenses
    .filter((expense) => expense.tipoDocumento !== 'TD04')
    .map((expense) => ({
      id: expense.id,
      dataScadenza: expense.dataScadenza,
      importoTotale: expense.totale,
      descrizione: `${expense.numeroDocumento} - ${expense.fornitore.ragioneSociale}`,
      pagamenti: expense.payments,
    })), 'passiva', asOfDate)
}

export function calculateAgingTotals(items: OpenDueItem[]): AgingTotals {
  const totals: Record<keyof AgingTotals, number> = {
    nonScaduto: 0,
    '0-30': 0,
    '31-60': 0,
    '61-90': 0,
    '>90': 0,
  }
  items.forEach((item) => {
    const bucket = item.fasciaAging ?? 'nonScaduto'
    totals[bucket] += cents(item.residuoAperto)
  })
  return {
    nonScaduto: euro(totals.nonScaduto),
    '0-30': euro(totals['0-30']),
    '31-60': euro(totals['31-60']),
    '61-90': euro(totals['61-90']),
    '>90': euro(totals['>90']),
  }
}

function buildOpenItems(
  documents: DueDocument[],
  direction: DueDirection,
  asOfDate: string,
): OpenDueItem[] {
  const asOf = parseDate(asOfDate)
  return documents.flatMap((document) => {
    if (!document.dataScadenza) return []
    const dueDate = parseDate(document.dataScadenza)
    if (!Number.isFinite(document.importoTotale) || document.importoTotale < 0) {
      throw new Error(`Importo non valido per la partita ${document.id}.`)
    }
    const totalCents = cents(document.importoTotale)
    const paidCents = Math.min(totalCents, (document.pagamenti || []).reduce((total, payment) => {
      if (!Number.isFinite(payment.importo)) {
        throw new Error(`Pagamento non valido per la partita ${document.id}.`)
      }
      if (payment.importo <= 0) return total
      parseDate(payment.data)
      if (payment.data > asOfDate) return total
      return total + cents(payment.importo)
    }, 0))
    const remainingCents = Math.max(0, totalCents - paidCents)
    if (remainingCents === 0) return []
    const daysLate = Math.max(0, Math.floor((asOf.getTime() - dueDate.getTime()) / 86_400_000))
    const aging = daysLate === 0 ? null
      : daysLate <= 30 ? '0-30'
        : daysLate <= 60 ? '31-60'
          : daysLate <= 90 ? '61-90'
            : '>90'
    return [{
      id: document.id,
      direzione: direction,
      descrizione: document.descrizione,
      dataScadenza: document.dataScadenza,
      importoTotale: euro(totalCents),
      importoPagato: euro(paidCents),
      residuoAperto: euro(remainingCents),
      giorniRitardo: daysLate,
      fasciaAging: aging,
    }]
  })
}

function validateDate(value: string): void {
  parseDate(value)
}

function parseDate(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`Data non valida: ${value}.`)
  const date = new Date(`${value}T00:00:00.000Z`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error(`Data non valida: ${value}.`)
  }
  return date
}
