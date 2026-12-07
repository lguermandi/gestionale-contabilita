import { describe, expect, it } from 'vitest'
import {
  buildDepreciationPosting,
  calculateAccrualAdjustment,
  calculateDepreciationSchedule,
  type AccrualItem,
  type DepreciableAsset,
} from './fixedAssetsAccruals'

const asset: DepreciableAsset = {
  id: 'asset-1',
  descrizione: 'Computer',
  dataAcquisto: '2024-07-01',
  costoStorico: 1200,
  aliquotaAnnua: 20,
  riduzionePrimoAnno: 'pro_rata',
  contoCespite: 'Attrezzature informatiche',
  contoFondoAmmortamento: 'Fondo ammortamento attrezzature',
  contoCostoAmmortamento: 'Ammortamento attrezzature',
  stato: 'attivo',
}

const accrual: AccrualItem = {
  id: 'accrual-1',
  descrizione: 'Canone assicurativo',
  tipo: 'risconto_attivo',
  importo: 100,
  contoEconomico: 'Assicurazioni',
  contoPatrimoniale: 'Risconti attivi',
  dataInizioCompetenza: '2026-07-01',
  dataFineCompetenza: '2027-06-30',
}

describe('cespiti e ratei/risconti', () => {
  it('calcola il pro-rata sul calendario dell’anno bisestile e genera la scrittura', () => {
    const schedule = calculateDepreciationSchedule(asset, 2024)

    expect(schedule).toEqual([{
      esercizio: 2024,
      quota: 120.66,
      fondoAmmortamento: 120.66,
      valoreNetto: 1079.34,
    }])
    expect(buildDepreciationPosting(asset, 2024, schedule[0].quota)).toEqual([
      {
        conto: 'Ammortamento attrezzature',
        descrizione: 'Ammortamento Computer esercizio 2024',
        gestione: '',
        dare: 120.66,
        avere: 0,
      },
      {
        conto: 'Fondo ammortamento attrezzature',
        descrizione: 'Ammortamento Computer esercizio 2024',
        gestione: '',
        dare: 0,
        avere: 120.66,
      },
    ])
    expect(buildDepreciationPosting(asset, 2024)[0].dare).toBe(120.66)
  })

  it('applica la riduzione del 50% nel primo anno e non supera il costo storico', () => {
    const halfYearAsset = {
      ...asset,
      dataAcquisto: '2026-01-01',
      costoStorico: 100,
      aliquotaAnnua: 33.333,
      riduzionePrimoAnno: '50_percento' as const,
    }
    const schedule = calculateDepreciationSchedule(halfYearAsset, 2030)

    expect(schedule[0].quota).toBe(16.67)
    expect(schedule[schedule.length - 1].fondoAmmortamento).toBeLessThanOrEqual(100)
    expect(schedule.every((line) => line.quota >= 0 && line.valoreNetto >= 0)).toBe(true)
  })

  it('interrompe il piano alla dismissione e riproporziona la quota dell’ultimo anno', () => {
    const disposedAsset = {
      ...asset,
      dataAcquisto: '2025-01-01',
      costoStorico: 1000,
      aliquotaAnnua: 20,
      riduzionePrimoAnno: 'intera' as const,
      stato: 'dismesso' as const,
      dataDismissione: '2026-07-01',
    }

    expect(calculateDepreciationSchedule(disposedAsset, 2028)).toEqual([
      { esercizio: 2025, quota: 200, fondoAmmortamento: 200, valoreNetto: 800 },
      { esercizio: 2026, quota: 99.73, fondoAmmortamento: 299.73, valoreNetto: 700.27 },
    ])
  })

  it('rifiuta dati cespite incoerenti e importi negativi', () => {
    expect(() => calculateDepreciationSchedule({ ...asset, costoStorico: -1 }, 2026))
      .toThrow('non negativo')
    expect(() => calculateDepreciationSchedule({
      ...asset,
      stato: 'dismesso',
      dataDismissione: undefined,
    }, 2026)).toThrow('data di dismissione')
  })

  it('calcola i giorni di competenza, l’assestamento risconto e lo storno al centesimo', () => {
    const result = calculateAccrualAdjustment(accrual, 2026)
    expect(result).toMatchObject({
      esercizio: 2026,
      giorniPeriodo: 365,
      giorniEsercizio: 184,
      quotaEsercizio: 50.41,
      importoAssestamento: 49.59,
    })
    expect(result.scrittura.map(({ dare, avere }) => [dare, avere])).toEqual([[49.59, 0], [0, 49.59]])
    expect(result.storno.map(({ dare, avere }) => [dare, avere])).toEqual([[0, 49.59], [49.59, 0]])
  })

  it('calcola ratei passivi e risconti passivi con i conti in Dare/Avere corretti', () => {
    const rateo = calculateAccrualAdjustment({
      ...accrual,
      tipo: 'rateo_passivo',
      contoEconomico: 'Interessi passivi',
      contoPatrimoniale: 'Ratei passivi',
    }, 2026)
    const risconto = calculateAccrualAdjustment({
      ...accrual,
      tipo: 'risconto_passivo',
      contoEconomico: 'Ricavi',
      contoPatrimoniale: 'Risconti passivi',
    }, 2026)
    const rateoAttivo = calculateAccrualAdjustment({
      ...accrual,
      tipo: 'rateo_attivo',
      contoEconomico: 'Interessi attivi',
      contoPatrimoniale: 'Ratei attivi',
    }, 2026)

    expect(rateo.importoAssestamento).toBe(50.41)
    expect(rateo.scrittura.map(({ conto, dare, avere }) => [conto, dare, avere])).toEqual([
      ['Interessi passivi', 50.41, 0],
      ['Ratei passivi', 0, 50.41],
    ])
    expect(risconto.scrittura.map(({ conto, dare, avere }) => [conto, dare, avere])).toEqual([
      ['Ricavi', 49.59, 0],
      ['Risconti passivi', 0, 49.59],
    ])
    expect(rateoAttivo.scrittura.map(({ conto, dare, avere }) => [conto, dare, avere])).toEqual([
      ['Ratei attivi', 50.41, 0],
      ['Interessi attivi', 0, 50.41],
    ])
  })

  it('gestisce esercizi senza competenza e rifiuta intervalli/importi non validi', () => {
    expect(calculateAccrualAdjustment(accrual, 2028)).toMatchObject({
      giorniEsercizio: 0,
      importoAssestamento: 0,
      scrittura: [],
    })
    expect(() => calculateAccrualAdjustment({
      ...accrual,
      dataFineCompetenza: '2026-06-30',
    }, 2026)).toThrow('non può precedere')
    expect(() => calculateAccrualAdjustment({ ...accrual, importo: -10 }, 2026))
      .toThrow('non negativo')
  })
})
