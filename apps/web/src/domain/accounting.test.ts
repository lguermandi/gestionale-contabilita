import { describe, expect, it } from 'vitest'
import { buildAccountingReports, buildAccountingReportsForYear, buildMonthlyIncomeSeries, calculateCashBalance, validateTransaction, type LedgerTransaction } from './accounting'

const transactions: LedgerTransaction[] = [
  {
    id: 'tx-1',
    data: '2026-01-01',
    totale: 100,
    movimenti: [
      { conto: 'Banca', descrizione: 'Incasso', gestione: '', dare: 100, avere: 0 },
      { conto: 'Ricavi vendite', descrizione: 'Vendita', gestione: 'Tipica', dare: 0, avere: 100 },
    ],
  },
  {
    id: 'tx-2',
    data: '2026-01-02',
    totale: 30,
    movimenti: [
      { conto: 'Costi materiali', descrizione: 'Acquisto', gestione: 'Tipica', dare: 30, avere: 0 },
      { conto: 'Banca', descrizione: 'Pagamento', gestione: '', dare: 0, avere: 30 },
    ],
  },
]

describe('motore contabile', () => {
  it('accetta una scrittura quadrata e rifiuta una scrittura sbilanciata', () => {
    expect(validateTransaction(transactions[0])).toEqual([])
    expect(validateTransaction({
      data: '2026-01-01',
      movimenti: [
        { conto: 'Cassa', descrizione: '', gestione: '', dare: 10, avere: 0 },
        { conto: 'Ricavi', descrizione: '', gestione: 'Tipica', dare: 0, avere: 9.99 },
      ],
    })).toContain('Il totale Dare deve essere uguale al totale Avere e maggiore di zero.')
  })

  it('mantiene i riferimenti al documento nelle scritture di incasso collegate', () => {
    const payment: LedgerTransaction = {
      id: 'payment-1',
      data: '2026-03-10',
      totale: 250,
      relatedDocumentType: 'invoice',
      relatedDocumentId: 'invoice-1',
      movimenti: [
        { conto: 'Banca c/c', descrizione: 'Incasso fattura 2026/001', gestione: '', dare: 250, avere: 0 },
        { conto: 'Crediti v/clienti', descrizione: 'Incasso fattura 2026/001', gestione: '', dare: 0, avere: 250 },
      ],
    }

    expect(validateTransaction(payment)).toEqual([])
    expect(payment).toMatchObject({ relatedDocumentType: 'invoice', relatedDocumentId: 'invoice-1' })
    expect(buildAccountingReports([payment]).saldi).toEqual(expect.arrayContaining([
      expect.objectContaining({ conto: 'Banca c/c', saldo: 250 }),
      expect.objectContaining({ conto: 'Crediti v/clienti', saldo: -250 }),
    ]))
  })

  it('rifiuta date impossibili', () => {
    expect(validateTransaction({
      data: '2026-02-31',
      movimenti: transactions[0].movimenti,
    })).toContain('Inserisci una data valida.')
  })

  it('calcola utile, stato patrimoniale e liquidità mantenendo il pareggio', () => {
    const reports = buildAccountingReports(transactions)

    expect(reports.contoEconomico).toMatchObject({ ricavi: 100, costi: 30, utile: 70 })
    expect(reports.statoPatrimoniale.totaleAttivita).toBe(70)
    expect(reports.statoPatrimoniale.totalePassivita).toBe(70)
    expect(reports.quadratura).toEqual({
      dare: 130,
      avere: 130,
      differenza: 0,
      registrazioniNonQuadrate: [],
    })
    expect(reports.liquidita).toEqual([
      { data: '2026-01-01', saldo: 100, variazione: 100 },
      { data: '2026-01-02', saldo: 70, variazione: -30 },
    ])
  })

  it('include la chiave della macchina coffee nella liquidità', () => {
    expect(calculateCashBalance({
      saldi: [{
        conto: 'Chiave macc. coffee cApp',
        totale_dare: 1.49,
        totale_avere: 0,
        saldo: 1.49,
      }],
    })).toBe(1.49)
  })

  it('mantiene capitale e riserve nello stato patrimoniale anche se hanno una gestione', () => {
    const reports = buildAccountingReports([{
      id: 'opening-equity',
      data: '2026-01-01',
      totale: 1300,
      movimenti: [
        { conto: 'Banca', descrizione: 'Saldo iniziale', gestione: '', dare: 1300, avere: 0 },
        { conto: 'Capitale sociale', descrizione: 'Saldo iniziale', gestione: 'Patrimoniale', dare: 0, avere: 1000 },
        { conto: 'Riserve legali', descrizione: 'Saldo iniziale', gestione: 'Patrimoniale', dare: 0, avere: 300 },
      ],
    }])

    expect(reports.contoEconomico).toMatchObject({ ricavi: 0, costi: 0, utile: 0, righe: [] })
    expect(reports.statoPatrimoniale.attivita).toContainEqual(expect.objectContaining({ conto: 'Banca', saldo: 1300 }))
    expect(reports.statoPatrimoniale.passivita).toEqual([
      { conto: 'Capitale sociale', saldo: 1000 },
      { conto: 'Riserve legali', saldo: 300 },
    ])
  })

  it('somma il saldo patrimoniale precedente ai movimenti del nuovo esercizio', () => {
    const reports = buildAccountingReportsForYear([
      {
        id: 'opening',
        data: '2024-01-01',
        totale: 100,
        movimenti: [
          { conto: 'Banca', descrizione: '', gestione: '', dare: 100, avere: 0 },
          { conto: 'Capitale sociale', descrizione: '', gestione: '', dare: 0, avere: 100 },
        ],
      },
      {
        id: 'payment',
        data: '2025-02-01',
        totale: 30,
        movimenti: [
          { conto: 'Costi materiali', descrizione: '', gestione: 'Tipica', dare: 30, avere: 0 },
          { conto: 'Banca', descrizione: '', gestione: '', dare: 0, avere: 30 },
        ],
      },
    ], 2025)

    expect(reports.contoEconomico).toMatchObject({ ricavi: 0, costi: 30, utile: -30 })
    expect(reports.statoPatrimoniale.attivita).toContainEqual(expect.objectContaining({ conto: 'Banca', saldo: 70 }))
    expect(reports.statoPatrimoniale.passivita).toEqual([
      { conto: 'Capitale sociale', saldo: 100 },
      { conto: "Risultato d'esercizio", saldo: -30 },
    ])
    expect(reports.statoPatrimoniale.totaleAttivita).toBe(70)
    expect(reports.statoPatrimoniale.totalePassivita).toBe(70)
  })

  it('mantiene la liquidità di apertura anche quando l’esercizio non ha movimenti', () => {
    const reports = buildAccountingReportsForYear([{
      id: 'opening-cash',
      data: '2025-01-01',
      totale: 1000,
      movimenti: [
        { conto: 'Banca', descrizione: '', gestione: '', dare: 1000, avere: 0 },
        { conto: 'Capitale sociale', descrizione: '', gestione: '', dare: 0, avere: 1000 },
      ],
    }], 2026)

    expect(reports.liquidita).toEqual([])
    expect(calculateCashBalance(reports)).toBe(1000)
  })

  it('include il portafoglio nel saldo di liquidità', () => {
    const reports = buildAccountingReports([{
      id: 'wallet',
      data: '2026-01-01',
      totale: 50,
      movimenti: [
        { conto: 'Portafoglio', descrizione: '', gestione: '', dare: 50, avere: 0 },
        { conto: 'Capitale sociale', descrizione: '', gestione: '', dare: 0, avere: 50 },
      ],
    }])

    expect(calculateCashBalance(reports)).toBe(50)
  })

  it('non confonde un portafoglio titoli con la liquidità', () => {
    const reports = buildAccountingReports([{
      id: 'securities-wallet',
      data: '2026-01-01',
      totale: 1050,
      movimenti: [
        { conto: 'Portafoglio', descrizione: '', gestione: '', dare: 50, avere: 0 },
        { conto: 'Portafoglio titoli', descrizione: '', gestione: '', dare: 1000, avere: 0 },
        { conto: 'Capitale sociale', descrizione: '', gestione: '', dare: 0, avere: 1050 },
      ],
    }])

    expect(calculateCashBalance(reports)).toBe(50)
    expect(reports.statoPatrimoniale.attivita).toContainEqual(
      expect.objectContaining({ conto: 'Portafoglio titoli', saldo: 1000 }),
    )
  })

  it('classifica la chiave coffee come disponibilità liquida', () => {
    const reports = buildAccountingReports([{
      id: 'equipment',
      data: '2026-01-01',
      totale: 125,
      movimenti: [
        { conto: 'Chiave macc. coffee cApp', descrizione: '', gestione: '', dare: 125, avere: 0 },
        { conto: 'Capitale sociale', descrizione: '', gestione: '', dare: 0, avere: 125 },
      ],
    }])

    expect(calculateCashBalance(reports)).toBe(125)
  })

  it('chiude il risultato dell’anno precedente quando viene trasferito a riserva', () => {
    const reports = buildAccountingReportsForYear([
      {
        id: 'profit',
        data: '2024-12-31',
        totale: 100,
        movimenti: [
          { conto: 'Banca', descrizione: '', gestione: '', dare: 100, avere: 0 },
          { conto: 'Ricavi vendite', descrizione: '', gestione: 'Tipica', dare: 0, avere: 100 },
        ],
      },
      {
        id: 'closing-transfer',
        data: '2025-01-01',
        totale: 100,
        movimenti: [
          { conto: "Risultato d'esercizio", descrizione: '', gestione: '', dare: 100, avere: 0 },
          { conto: 'Altre riserve', descrizione: '', gestione: '', dare: 0, avere: 100 },
        ],
      },
    ], 2025)

    expect(reports.contoEconomico).toMatchObject({ ricavi: 0, costi: 0, utile: 0 })
    expect(reports.statoPatrimoniale.attivita).toContainEqual(expect.objectContaining({ conto: 'Banca', saldo: 100 }))
    expect(reports.statoPatrimoniale.passivita).toEqual([
      { conto: 'Altre riserve', saldo: 100 },
    ])
    expect(reports.statoPatrimoniale.totaleAttivita).toBe(100)
    expect(reports.statoPatrimoniale.totalePassivita).toBe(100)
  })

  it('raggruppa ricavi e costi per mese e ignora gli altri esercizi', () => {
    const series = buildMonthlyIncomeSeries([
      ...transactions,
      {
        id: 'tx-3',
        data: '2025-01-10',
        totale: 500,
        movimenti: [
          { conto: 'Banca', descrizione: 'Incasso', gestione: '', dare: 500, avere: 0 },
          { conto: 'Ricavi vendite', descrizione: 'Vendita', gestione: 'Tipica', dare: 0, avere: 500 },
        ],
      },
    ], 2026)

    expect(series).toHaveLength(12)
    expect(series[0]).toEqual({ mese: 1, ricavi: 100, costi: 30 })
    expect(series[1]).toEqual({ mese: 2, ricavi: 0, costi: 0 })
  })

  it('netta i movimenti dello stesso conto e mantiene quadratura in presenza di rimborsi', () => {
    const transactionsWithRefund: LedgerTransaction[] = [
      {
        id: 'coffee-cost',
        data: '2026-01-01',
        totale: 92.75,
        movimenti: [
          { conto: 'caffetteria', descrizione: '', gestione: 'Tipica', dare: 92.75, avere: 0 },
          { conto: 'Banca', descrizione: '', gestione: '', dare: 0, avere: 92.75 },
        ],
      },
      {
        id: 'coffee-refund',
        data: '2026-01-02',
        totale: 8.4,
        movimenti: [
          { conto: 'Banca', descrizione: '', gestione: '', dare: 8.4, avere: 0 },
          { conto: 'caffetteria', descrizione: '', gestione: 'Tipica', dare: 0, avere: 8.4 },
        ],
      },
      {
        id: 'income',
        data: '2026-01-03',
        totale: 120,
        movimenti: [
          { conto: 'Banca', descrizione: '', gestione: '', dare: 120, avere: 0 },
          { conto: 'Ricavi vendite', descrizione: '', gestione: 'Tipica', dare: 0, avere: 120 },
        ],
      },
    ]
    const reports = buildAccountingReports(transactionsWithRefund)

    expect(reports.contoEconomico).toMatchObject({ ricavi: 120, costi: 84.35, utile: 35.65 })
    expect(reports.contoEconomico.righe).toContainEqual(expect.objectContaining({
      conto: 'caffetteria',
      ricavi: 0,
      costi: 84.35,
    }))
    expect(reports.statoPatrimoniale.totaleAttivita).toBe(35.65)
    expect(reports.statoPatrimoniale.totalePassivita).toBe(35.65)
    expect(reports.quadratura.differenza).toBe(0)
    expect(buildMonthlyIncomeSeries(transactionsWithRefund, 2026)[0]).toEqual({
      mese: 1,
      ricavi: 120,
      costi: 84.35,
    })
  })

  it('conserva i saldi patrimoniali non gestionali dello stesso conto economico', () => {
    const report = buildAccountingReports([{
      id: 'mixed-posting',
      data: '2026-01-01',
      totale: 175,
      movimenti: [
        { conto: 'Banca', descrizione: '', gestione: '', dare: 100, avere: 0 },
        { conto: 'Spese', descrizione: '', gestione: 'Tipica', dare: 50, avere: 0 },
        { conto: 'Spese', descrizione: '', gestione: '', dare: 25, avere: 0 },
        { conto: 'Ricavi vendite', descrizione: '', gestione: 'Tipica', dare: 0, avere: 175 },
      ],
    }])

    expect(report.contoEconomico).toMatchObject({ ricavi: 175, costi: 50, utile: 125 })
    expect(report.statoPatrimoniale.attivita).toContainEqual(expect.objectContaining({ conto: 'Banca', saldo: 100 }))
    expect(report.statoPatrimoniale.attivita).toContainEqual(expect.objectContaining({ conto: 'Spese', saldo: 25 }))
    expect(report.statoPatrimoniale.totaleAttivita).toBe(125)
    expect(report.statoPatrimoniale.totalePassivita).toBe(125)
  })

  it('mantiene separate le componenti dello stesso conto assegnate a gestioni diverse', () => {
    const report = buildAccountingReports([{
      id: 'financial-and-operating-income',
      data: '2026-01-01',
      totale: 100,
      movimenti: [
        { conto: 'Banca', descrizione: '', gestione: '', dare: 100, avere: 0 },
        { conto: 'Entrate diverse', descrizione: '', gestione: 'Tipica', dare: 0, avere: 70 },
        { conto: 'Entrate diverse', descrizione: '', gestione: 'Finanziaria', dare: 0, avere: 30 },
      ],
    }])

    expect(report.contoEconomico.righe).toEqual([
      { conto: 'Entrate diverse', gestione: 'Finanziaria', ricavi: 30, costi: 0, saldo: 30 },
      { conto: 'Entrate diverse', gestione: 'Tipica', ricavi: 70, costi: 0, saldo: 70 },
    ])
    expect(report.contoEconomico.ricavi).toBe(100)
  })

  it('riporta lo sbilancio effettivo senza creare scritture di quadratura artificiali', () => {
    const reports = buildAccountingReports([{
      id: 'unbalanced',
      data: '2026-01-01',
      totale: 100,
      movimenti: [
        { conto: 'Banca', descrizione: '', gestione: '', dare: 100, avere: 0 },
        { conto: 'Ricavi vendite', descrizione: '', gestione: 'Tipica', dare: 0, avere: 99.98 },
      ],
    }])

    expect(reports.quadratura.differenza).toBe(0.02)
    expect(reports.quadratura.registrazioniNonQuadrate).toEqual([
      { id: 'unbalanced', data: '2026-01-01', differenza: 0.02 },
    ])
    expect(reports.statoPatrimoniale.totaleAttivita - reports.statoPatrimoniale.totalePassivita).toBeCloseTo(0.02, 10)
  })

  it('segnala registrazioni non quadrate anche quando gli sbilanci si compensano nel totale', () => {
    const reports = buildAccountingReportsForYear([
      {
        id: 'debit-surplus',
        data: '2025-01-01',
        totale: 100,
        movimenti: [
          { conto: 'Banca', descrizione: '', gestione: '', dare: 100, avere: 0 },
          { conto: 'Ricavi', descrizione: '', gestione: 'Tipica', dare: 0, avere: 99.98 },
        ],
      },
      {
        id: 'credit-surplus',
        data: '2025-01-02',
        totale: 99.98,
        movimenti: [
          { conto: 'Costi', descrizione: '', gestione: 'Tipica', dare: 99.98, avere: 0 },
          { conto: 'Banca', descrizione: '', gestione: '', dare: 0, avere: 100 },
        ],
      },
    ], 2025)

    expect(reports.quadratura.differenza).toBe(0)
    expect(reports.quadratura.registrazioniNonQuadrate).toEqual([
      { id: 'debit-surplus', data: '2025-01-01', differenza: 0.02 },
      { id: 'credit-surplus', data: '2025-01-02', differenza: -0.02 },
    ])
  })
})