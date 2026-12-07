import { describe, expect, it } from 'vitest'
import {
  analyzeJournalEntries,
  assertPeriodUnlocked,
  type AuditLogEntry,
  type JournalEntryForTesting,
} from './accountingControls'

describe('lock date e test delle scritture contabili', () => {
  it('blocca le date incluse nel lock date, nei periodi o negli esercizi chiusi', () => {
    const config = {
      lockedUntilDate: '2026-03-31',
      lockedPeriods: ['2026-05'],
      lockedYears: [2024],
    }

    expect(() => assertPeriodUnlocked('2026-03-31', config)).toThrow('è bloccato')
    expect(() => assertPeriodUnlocked('2026-05-01', config)).toThrow('è bloccato')
    expect(() => assertPeriodUnlocked('2024-12-31', config)).toThrow('è bloccato')
    expect(() => assertPeriodUnlocked('2026-04-01', config)).not.toThrow()
  })

  it('consente lo sblocco solo con autorizzazione amministrativa motivata', () => {
    const config = { lockedPeriods: ['2026-05'] }
    expect(() => assertPeriodUnlocked('2026-05-02', config, {
      ruolo: 'amministratore',
      motivazione: 'Rettifica autorizzata',
    })).not.toThrow()
    expect(() => assertPeriodUnlocked('2026-05-02', config, {
      ruolo: 'amministratore',
      motivazione: ' ',
    })).toThrow('è bloccato')
  })

  it('rifiuta date e configurazioni di blocco malformate', () => {
    expect(() => assertPeriodUnlocked('2026-02-30', {})).toThrow('Data non valida')
    expect(() => assertPeriodUnlocked('2026-02-01', { lockedUntilDate: '2026-13-01' }))
      .toThrow('Data non valida')
    expect(() => assertPeriodUnlocked('2026-02-01', { lockedPeriods: ['2026-13'] }))
      .toThrow('Periodo di blocco non valido')
  })

  it('segnala sbilanciamenti, weekend/festivi, importi tondi e anomalie temporali e contabili', () => {
    const transaction: JournalEntryForTesting = {
      id: 'journal-1',
      data: '2026-12-27',
      totale: 10_000,
      manuale: true,
      createdAt: '2026-12-27T23:15:00Z',
      movimenti: [
        { conto: 'Costi generali', descrizione: '', gestione: '', dare: 0, avere: 10_000 },
        { conto: 'Banca c/c', descrizione: '', gestione: 'Azienda', dare: 9_999, avere: 0 },
      ],
    }

    const [analysis] = analyzeJournalEntries([transaction], {
      holidays: ['2026-12-27'],
      accountNatures: { 'Costi generali': 'cost', 'Banca c/c': 'asset' },
      daysNearMonthEnd: 5,
      daysNearYearEnd: 5,
    })
    const flags = analysis.anomalyFlags.map(({ tipo }) => tipo)
    expect(flags).toEqual(expect.arrayContaining([
      'unbalanced',
      'weekend',
      'holiday',
      'round_amount',
      'manual_entry',
      'outside_business_hours',
      'near_month_end',
      'near_year_end',
      'economic_without_management',
      'patrimonial_with_management',
    ]))
    expect(analysis.anomalyFlags.find(({ tipo }) => tipo === 'unbalanced')?.importo).toBe(1)
  })

  it('non segnala una scrittura ordinaria bilanciata e in orario', () => {
    const ordinary: JournalEntryForTesting = {
      id: 'ordinary',
      data: '2026-01-05',
      totale: 25.5,
      manuale: false,
      createdAt: '2026-01-05T10:00:00Z',
      movimenti: [
        { conto: 'Costi generali', descrizione: '', gestione: 'Amministrazione', dare: 25.5, avere: 0 },
        { conto: 'Banca c/c', descrizione: '', gestione: '', dare: 0, avere: 25.5 },
      ],
    }

    expect(analyzeJournalEntries([ordinary], {
      accountNatures: { 'Costi generali': 'cost', 'Banca c/c': 'asset' },
    })[0].anomalyFlags).toEqual([])
  })

  it('segnala importi invalidi e rifiuta timestamp/opzioni non validi', () => {
    const invalidAmount: JournalEntryForTesting = {
      id: 'invalid',
      data: '2026-01-05',
      totale: 0,
      movimenti: [
        { conto: 'Cassa', descrizione: '', gestione: '', dare: -1, avere: 0 },
      ],
    }
    expect(analyzeJournalEntries([invalidAmount])[0].anomalyFlags.map(({ tipo }) => tipo))
      .toContain('invalid_amount')
    expect(() => analyzeJournalEntries([{
      ...invalidAmount,
      createdAt: '2026-01-05',
    }])).toThrow('Timestamp di creazione non valido')
    expect(() => analyzeJournalEntries([], { roundAmountStep: 0 })).toThrow('passo')
  })

  it('fornisce il tipo condiviso per le azioni di audit', () => {
    const entry: AuditLogEntry = {
      timestamp: '2026-12-07T17:00:00.000Z',
      azione: 'reconcile',
      targetId: 'statement-line-1',
      sintesiModifiche: 'Riconciliato con movimento di Prima Nota',
      entityId: 'entity-1',
      dettaglio: { ledgerTransactionId: 'transaction-1' },
    }
    expect(entry.azione).toBe('reconcile')
  })
})
