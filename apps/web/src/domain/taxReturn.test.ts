import { describe, expect, it } from 'vitest'
import {
  calculatePrivateEmploymentTax,
  DEFAULT_PRIVATE_EMPLOYMENT_TAX_CONFIG,
} from './tax'
import {
  calculatePrivateTaxReturn,
  DEFAULT_PRIVATE_TAX_RETURN_INPUTS,
} from './taxReturn'

function employmentTax(income: number) {
  return calculatePrivateEmploymentTax([{
    id: 'employment',
    data: '2026-12-31',
    totale: income,
    movimenti: [{ conto: 'Retribuzioni', descrizione: '', gestione: '', dare: 0, avere: income }],
  }], 2026, {
    ...DEFAULT_PRIVATE_EMPLOYMENT_TAX_CONFIG,
    contiReddito: ['Retribuzioni'],
  })
}

describe('simulazione dichiarazione dei redditi del profilo Privato', () => {
  it('restituisce saldo zero senza redditi, ritenute o oneri', () => {
    const result = calculatePrivateTaxReturn(
      calculatePrivateEmploymentTax([], 2026),
      DEFAULT_PRIVATE_EMPLOYMENT_TAX_CONFIG,
      DEFAULT_PRIVATE_TAX_RETURN_INPUTS,
    )

    expect(result).toMatchObject({
      redditoComplessivo: 0,
      totaleDeduzioni: 0,
      redditoImponibile: 0,
      detrazioniApplicate: 0,
      impostaTotaleStimata: 0,
      saldoStimato: 0,
      tipoSaldo: 'in_pareggio',
    })
  })

  it('applica le deduzioni ammesse e le principali detrazioni con soglie e massimali', () => {
    const result = calculatePrivateTaxReturn(employmentTax(20_000), DEFAULT_PRIVATE_EMPLOYMENT_TAX_CONFIG, {
      ...DEFAULT_PRIVATE_TAX_RETURN_INPUTS,
      previdenzaComplementare: 6_000,
      speseSanitarie: 1_000,
      interessiMutuoPrimaCasa: 5_000,
      premiAssicurativiAmmessi: 600,
      speseScuola: 3_000,
      numeroStudenti: 2,
      speseVeterinarie: 700,
    })

    expect(result.totaleDeduzioni).toBe(5_164.57)
    expect(result.redditoImponibile).toBe(14_835.43)
    expect(result.detrazioniSpese.find((line) => line.label.startsWith('Spese sanitarie'))?.importo).toBe(165.47)
    expect(result.detrazioniSpese.find((line) => line.label.startsWith('Interessi mutuo'))?.importo).toBe(760)
    expect(result.detrazioniSpese.find((line) => line.label.startsWith('Spese scolastiche'))?.spesaAmmessa).toBe(2_000)
    expect(result.detrazioniSpese.find((line) => line.label.startsWith('Spese veterinarie'))?.spesaAmmessa).toBe(420.89)
    expect(result.detrazioniApplicate).toBe(1_457.15)
    expect(result.detrazioniNonCapienti).toBe(28.99)
  })

  it('applica il massimale degli oneri per redditi superiori a 75.000 euro', () => {
    const result = calculatePrivateTaxReturn(employmentTax(80_000), DEFAULT_PRIVATE_EMPLOYMENT_TAX_CONFIG, {
      ...DEFAULT_PRIVATE_TAX_RETURN_INPUTS,
      speseScuola: 10_000,
      numeroStudenti: 10,
      speseUniversitarieAmmesse: 10_000,
    })

    expect(result.massimaleOneri).toBe(7_000)
    expect(result.detrazioniSpese
      .filter((line) => ['Spese scolastiche (1.000 € per studente)', 'Spese universitarie entro i limiti ministeriali'].includes(line.label))
      .reduce((sum, line) => sum + line.spesaAmmessa, 0)).toBe(7_000)
    expect(result.totaleDetrazioniRichieste).toBe(1_330)
  })

  it('sceglie tra detrazione o deduzione delle erogazioni ETS in base al vantaggio stimato', () => {
    const result = calculatePrivateTaxReturn(employmentTax(60_000), DEFAULT_PRIVATE_EMPLOYMENT_TAX_CONFIG, {
      ...DEFAULT_PRIVATE_TAX_RETURN_INPUTS,
      donazioniEts: 1_000,
    })

    expect(result.metodoDonazioni).toBe('deduzione')
    expect(result.deduzioni.find((line) => line.label.includes('ETS/ODV'))?.importo).toBe(1_000)
    expect(result.detrazioniSpese.find((line) => line.label.startsWith('Donazioni ETS'))?.importo).toBe(0)
  })

  it('limita le detrazioni all’IRPEF disponibile senza trasformarle in importi negativi', () => {
    const result = calculatePrivateTaxReturn(employmentTax(5_000), DEFAULT_PRIVATE_EMPLOYMENT_TAX_CONFIG, {
      ...DEFAULT_PRIVATE_TAX_RETURN_INPUTS,
      speseSanitarie: 20_000,
      altreRitenuteEAcconti: 100,
    })

    expect(result.detrazioniApplicate).toBe(0)
    expect(result.detrazioniNonCapienti).toBeGreaterThan(0)
    expect(result.impostaTotaleStimata).toBe(0)
    expect(result.ritenuteEAcconti).toBe(100)
    expect(result.saldoStimato).toBe(-100)
    expect(result.tipoSaldo).toBe('possibile_rimborso')
  })
})
