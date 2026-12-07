import { describe, expect, it } from 'vitest'
import type { LedgerTransaction } from './accounting'
import {
  generateBalanceSheetClosing,
  generateBalanceSheetReopening,
  generateIncomeClosing,
  generateYearEndClosingPlan,
  type YearEndClosingOptions,
} from './yearEndClosing'

const options: YearEndClosingOptions = {
  accountNatures: {
    'Banca c/c': 'asset',
    'Capitale Sociale': 'equity',
    'Ricavi vendite': 'revenue',
    'Costi materiali': 'cost',
    "Risultato d'esercizio": 'equity',
  },
}

const transactions: LedgerTransaction[] = [
  {
    id: 'opening-2025',
    data: '2025-01-01',
    totale: 1000,
    movimenti: [
      { conto: 'Banca c/c', descrizione: 'Apertura', gestione: '', dare: 1000, avere: 0 },
      { conto: 'Capitale Sociale', descrizione: 'Apertura', gestione: '', dare: 0, avere: 1000 },
    ],
  },
  {
    id: 'revenue-2026',
    data: '2026-02-01',
    totale: 100,
    movimenti: [
      { conto: 'Banca c/c', descrizione: 'Incasso', gestione: '', dare: 100, avere: 0 },
      { conto: 'Ricavi vendite', descrizione: 'Vendita', gestione: 'Tipica', dare: 0, avere: 100 },
    ],
  },
  {
    id: 'cost-2026',
    data: '2026-03-01',
    totale: 30,
    movimenti: [
      { conto: 'Costi materiali', descrizione: 'Acquisto', gestione: 'Tipica', dare: 30, avere: 0 },
      { conto: 'Banca c/c', descrizione: 'Pagamento', gestione: '', dare: 0, avere: 30 },
    ],
  },
]

describe('chiusura e riapertura dell’esercizio', () => {
  it('genera scritture economiche, patrimoniali e riapertura quadrate e deterministiche', () => {
    const plan = generateYearEndClosingPlan(transactions, 2026, options)
    const repeatedPlan = generateYearEndClosingPlan(transactions, 2026, options)

    expect(plan).toEqual(repeatedPlan)
    expect(plan.chiusuraEconomici).toMatchObject({
      id: 'chiusura-economici-2026',
      data: '2026-12-31',
      movimenti: [
        { conto: 'Costi materiali', dare: 0, avere: 30 },
        { conto: 'Ricavi vendite', dare: 100, avere: 0 },
        { conto: "Risultato d'esercizio", dare: 0, avere: 70 },
      ],
    })
    expect(plan.chiusuraPatrimoniali).toMatchObject({
      id: 'chiusura-patrimoniale-2026',
      data: '2026-12-31',
      movimenti: [
        { conto: 'Banca c/c', dare: 0, avere: 1070 },
        { conto: 'Capitale Sociale', dare: 1000, avere: 0 },
        { conto: "Risultato d'esercizio", dare: 70, avere: 0 },
      ],
    })
    expect(plan.riaperturaPatrimoniali).toMatchObject({
      id: 'riapertura-patrimoniale-2027',
      data: '2027-01-01',
      movimenti: [
        { conto: 'Banca c/c', dare: 1070, avere: 0 },
        { conto: 'Capitale Sociale', dare: 0, avere: 1000 },
        { conto: "Risultato d'esercizio", dare: 0, avere: 70 },
      ],
    })
    expect(plan.quadratura).toEqual({
      chiusuraEconomici: { dare: 100, avere: 100, differenza: 0 },
      chiusuraPatrimoniali: { dare: 1070, avere: 1070, differenza: 0 },
      riaperturaPatrimoniali: { dare: 1070, avere: 1070, differenza: 0 },
    })
  })

  it('registra il risultato negativo in Dare e non produce scritture economiche senza movimenti', () => {
    const lossEntries: LedgerTransaction[] = [{
      id: 'loss',
      data: '2026-06-01',
      totale: 100,
      movimenti: [
        { conto: 'Costi materiali', descrizione: '', gestione: 'Tipica', dare: 100, avere: 0 },
        { conto: 'Banca c/c', descrizione: '', gestione: '', dare: 0, avere: 100 },
      ],
    }, {
      id: 'small-revenue',
      data: '2026-06-02',
      totale: 30,
      movimenti: [
        { conto: 'Banca c/c', descrizione: '', gestione: '', dare: 30, avere: 0 },
        { conto: 'Ricavi vendite', descrizione: '', gestione: 'Tipica', dare: 0, avere: 30 },
      ],
    }]
    const closing = generateIncomeClosing(lossEntries, 2026, options)

    expect(closing?.movimenti.find(({ conto }) => conto === "Risultato d'esercizio"))
      .toMatchObject({ dare: 70, avere: 0 })
    expect(generateIncomeClosing([], 2026, options)).toBeNull()
  })

  it('chiude solo i conti patrimoniali e riapre ogni saldo al primo gennaio successivo', () => {
    const incomeClosing = generateIncomeClosing(transactions, 2026, options)!
    const closing = generateBalanceSheetClosing([...transactions, incomeClosing], 2026, options)!
    const reopening = generateBalanceSheetReopening(closing, 2026)

    expect(closing.movimenti.map(({ conto }) => conto)).toEqual([
      'Banca c/c',
      'Capitale Sociale',
      "Risultato d'esercizio",
    ])
    expect(reopening.movimenti.every((movement, index) => (
      movement.dare === closing.movimenti[index].avere
      && movement.avere === closing.movimenti[index].dare
    ))).toBe(true)
  })

  it('rifiuta bilanci di chiusura non quadrati, classificazioni mancanti e date di riapertura errate', () => {
    expect(() => generateBalanceSheetClosing(transactions, 2026, options))
      .toThrow('non quadrano')
    expect(() => generateBalanceSheetClosing(transactions, 2026, {
      accountNatures: {},
    })).toThrow('Classificazione contabile mancante')

    const closing = generateYearEndClosingPlan(transactions, 2026, options).chiusuraPatrimoniali!
    expect(() => generateBalanceSheetReopening({ ...closing, data: '2026-12-30' }, 2026))
      .toThrow('datata al 31/12')
  })

  it('impedisce di chiudere scritture sorgenti non quadrate', () => {
    expect(() => generateIncomeClosing([{
      id: 'unbalanced-source',
      data: '2026-06-01',
      totale: 100,
      movimenti: [
        { conto: 'Costi materiali', descrizione: '', gestione: 'Tipica', dare: 100, avere: 0 },
        { conto: 'Banca c/c', descrizione: '', gestione: '', dare: 0, avere: 99 },
      ],
    }], 2026, options)).toThrow('differenza 1,00 €')
  })
})
