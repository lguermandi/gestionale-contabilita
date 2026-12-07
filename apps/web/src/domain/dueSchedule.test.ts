import { describe, expect, it } from 'vitest'
import type { InvoiceCustomer, InvoiceTotals } from './invoicing'
import type { ReceivableDocument, PayableDocument } from './dueSchedule'
import { buildPayablesSchedule, buildReceivablesSchedule, calculateAgingTotals } from './dueSchedule'

const customer: InvoiceCustomer = {
  ragioneSociale: 'Cliente S.r.l.',
  indirizzo: 'Via Roma 1',
  partitaIva: '12345678901',
  email: 'cliente@example.test',
}
const totals: InvoiceTotals = {
  imponibile: 100,
  cassa: 0,
  baseIva: 100,
  iva: 22,
  ivaPerAliquota: [{ aliquota: 22, baseIva: 100, iva: 22 }],
  ritenuta: 0,
  bollo: 0,
  totale: 122,
}

function invoice(
  id: string,
  dueDate: string,
  amount: number,
  payments: ReceivableDocument['payments'] = [],
): ReceivableDocument {
  return {
    id,
    documentType: 'TD01',
    numero: id,
    cliente: customer,
    totali: { ...totals, totale: amount },
    payments,
    pagamento: { metodo: 'Bonifico', scadenza: dueDate, incassata: false },
  }
}

function expense(
  id: string,
  dueDate: string,
  amount: number,
  payments: PayableDocument['payments'] = [],
): PayableDocument {
  return {
    id,
    tipoDocumento: 'TD01',
    numeroDocumento: id,
    fornitore: { ...customer, ragioneSociale: 'Fornitore S.r.l.' },
    totale: amount,
    dataScadenza: dueDate,
    payments,
  }
}

describe('scadenzario attivo e passivo', () => {
  it('calcola residui, pagamenti alla data e fasce di aging inclusive', () => {
    const items = buildReceivablesSchedule([
      invoice('current', '2026-05-01', 100),
      invoice('partial', '2026-04-01', 100, [
        { data: '2026-04-15', importo: 20.25, conto: 'Banca' },
        { data: '2026-05-02', importo: 50, conto: 'Banca' },
      ]),
      invoice('31-days', '2026-03-31', 10),
      invoice('60-days', '2026-03-02', 20),
      invoice('61-days', '2026-03-01', 45),
      invoice('90-days', '2026-01-31', 5),
      invoice('91-days', '2026-01-30', 5),
    ], '2026-05-01')

    expect(items.map(({ id, giorniRitardo, fasciaAging, residuoAperto }) => ({
      id, giorniRitardo, fasciaAging, residuoAperto,
    }))).toEqual([
      { id: 'current', giorniRitardo: 0, fasciaAging: null, residuoAperto: 100 },
      { id: 'partial', giorniRitardo: 30, fasciaAging: '0-30', residuoAperto: 79.75 },
      { id: '31-days', giorniRitardo: 31, fasciaAging: '31-60', residuoAperto: 10 },
      { id: '60-days', giorniRitardo: 60, fasciaAging: '31-60', residuoAperto: 20 },
      { id: '61-days', giorniRitardo: 61, fasciaAging: '61-90', residuoAperto: 45 },
      { id: '90-days', giorniRitardo: 90, fasciaAging: '61-90', residuoAperto: 5 },
      { id: '91-days', giorniRitardo: 91, fasciaAging: '>90', residuoAperto: 5 },
    ])
    expect(calculateAgingTotals(items)).toEqual({
      nonScaduto: 100,
      '0-30': 79.75,
      '31-60': 30,
      '61-90': 50,
      '>90': 5,
    })
  })

  it('esclude saldi chiusi, crediti e autofatture e mantiene i residui non negativi', () => {
    const items = buildReceivablesSchedule([
      invoice('paid', '2026-01-01', 100, [{ data: '2026-01-02', importo: 110, conto: 'Banca' }]),
      { ...invoice('credit-note', '2026-01-01', 10), documentType: 'TD04' },
      { ...invoice('reverse-charge', '2026-01-01', 10), documentType: 'TD17' },
    ], '2026-03-01')

    expect(items).toEqual([])
  })

  it('costruisce partite passive e omette saldate o senza scadenza', () => {
    const items = buildPayablesSchedule([
      expense('open', '2025-12-31', 200, [{ data: '2026-01-01', importo: 50, conto: 'Banca' }]),
      expense('closed', '2026-01-01', 10, [{ data: '2026-01-02', importo: 10, conto: 'Banca' }]),
      { ...expense('no-due-date', '2026-01-01', 25), dataScadenza: undefined },
    ], '2026-04-01')

    expect(items).toEqual([{
      id: 'open',
      direzione: 'passiva',
      descrizione: 'open - Fornitore S.r.l.',
      dataScadenza: '2025-12-31',
      importoTotale: 200,
      importoPagato: 50,
      residuoAperto: 150,
      giorniRitardo: 91,
      fasciaAging: '>90',
    }])
  })

  it('valida la data di riferimento e la scadenza', () => {
    expect(() => buildReceivablesSchedule([invoice('bad', '2026-02-31', 10)], '2026-03-01'))
      .toThrow('Data non valida')
    expect(() => buildPayablesSchedule([], 'ieri')).toThrow('Data non valida')
  })
})
