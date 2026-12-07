import { describe, expect, it } from 'vitest'
import { chartAccountNatures, formatEuro, parseItalianAmount } from './accountingUi'

describe('strumenti UI per la contabilità', () => {
  it('legge importi con separatori italiani e internazionali', () => {
    expect(parseItalianAmount('1.234,56 €')).toBe(1234.56)
    expect(parseItalianAmount('1,25')).toBe(1.25)
    expect(parseItalianAmount('1234.56')).toBe(1234.56)
    expect(parseItalianAmount('')).toBeNull()
    expect(parseItalianAmount('12,3,4')).toBeNull()
  })

  it('usa la formattazione euro italiana e classifica i conti del piano', () => {
    expect(formatEuro.format(1234.5)).toContain('1.234,50')
    expect(chartAccountNatures([
      { codice: '1', descrizione: 'Banca', tipo: 'Attività', gestione: '', attivo: true },
      { codice: '2', descrizione: 'Capitale sociale', tipo: 'Patrimonio netto', gestione: '', attivo: true },
      { codice: '3', descrizione: 'Ricavi servizi', tipo: 'Ricavo', gestione: '', attivo: true },
      { codice: '4', descrizione: 'Costi servizi', tipo: 'Costo', gestione: '', attivo: true },
    ])).toEqual({
      Banca: 'asset',
      'Capitale sociale': 'equity',
      'Ricavi servizi': 'revenue',
      'Costi servizi': 'cost',
    })
  })
})
