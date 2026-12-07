import { describe, expect, it } from 'vitest'
import type { LedgerTransaction } from './accounting'
import {
  createMissingLedgerDrafts,
  matchBankStatement,
  parseBankCsv,
  parseBankOfx,
} from './bankReconciliation'

const ledger: LedgerTransaction[] = [
  {
    id: 'tx-bank-1',
    data: '2026-03-10',
    totale: 122,
    movimenti: [
      { conto: 'Banca c/c', descrizione: 'Fattura FT-10', gestione: '', dare: 0, avere: 122 },
      { conto: 'Fornitori', descrizione: 'Fattura FT-10', gestione: '', dare: 122, avere: 0 },
    ],
  },
  {
    id: 'tx-bank-2',
    data: '2026-03-12',
    totale: 2.5,
    movimenti: [
      { conto: 'Spese bancarie', descrizione: 'Commissioni', gestione: '', dare: 2.5, avere: 0 },
      { conto: 'Banca c/c', descrizione: 'Commissioni', gestione: '', dare: 0, avere: 2.5 },
    ],
  },
]

describe('riconciliazione bancaria', () => {
  it('importa CSV con separatore e decimali italiani, virgole nei campi quotati', () => {
    expect(parseBankCsv([
      'Data;Descrizione;Importo;Riferimento',
      '10/03/2026;"Pagamento, FT-10";-1.234,56;A-1',
      '11/03/2026;Incasso;250.75;A-2',
    ].join('\n'))).toEqual([
      {
        id: 'csv-2',
        data: '2026-03-10',
        descrizione: 'Pagamento, FT-10',
        importo: -1234.56,
        riferimento: 'A-1',
      },
      {
        id: 'csv-3',
        data: '2026-03-11',
        descrizione: 'Incasso',
        importo: 250.75,
        riferimento: 'A-2',
      },
    ])
  })

  it('rileva CSV con virgole e punto decimale e supporta le colonne addebito/accredito', () => {
    expect(parseBankCsv([
      'Date,Description,Debit,Credit,Reference',
      '2026-03-10,Payment,45.20,,R-1',
      '2026-03-11,Refund,,8.10,R-2',
    ].join('\n')).map(({ data, importo }) => ({ data, importo }))).toEqual([
      { data: '2026-03-10', importo: -45.2 },
      { data: '2026-03-11', importo: 8.1 },
    ])
  })

  it('rifiuta date e importi CSV non validi con il numero della riga', () => {
    expect(() => parseBankCsv('Data;Importo\n31/02/2026;1,00')).toThrow('riga 2')
    expect(() => parseBankCsv('Data;Importo\n01/03/2026;non valido')).toThrow('riga 2')
  })

  it('importa transazioni OFX/QFX con FITID e causale', () => {
    const records = parseBankOfx(`<OFX><BANKTRANLIST>
      <STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260310120000<TRNAMT>-12.34<FITID>fit-10<NAME>Canone<MEMO>Mensile</STMTTRN>
    </BANKTRANLIST></OFX>`)

    expect(records).toEqual([{
      id: 'ofx-fit-10',
      data: '2026-03-10',
      importo: -12.34,
      descrizione: 'Canone - Mensile',
      riferimento: 'fit-10',
    }])
  })

  it('legge record QFX in formato SGML senza tag di chiusura', () => {
    const records = parseBankOfx(`<OFX><BANKTRANLIST>
      <STMTTRN><DTPOSTED>20260310<TRNAMT>-5.00<FITID>qfx-1<NAME>Addebito
      <STMTTRN><DTPOSTED>20260311<TRNAMT>7.50<FITID>qfx-2<NAME>Accredito
    </BANKTRANLIST></OFX>`)

    expect(records.map(({ data, importo, riferimento }) => ({ data, importo, riferimento }))).toEqual([
      { data: '2026-03-10', importo: -5, riferimento: 'qfx-1' },
      { data: '2026-03-11', importo: 7.5, riferimento: 'qfx-2' },
    ])
  })

  it('abbina date/importi, ammette la tolleranza impostata e segnala righe non abbinate/duplicate', () => {
    const results = matchBankStatement([
      { id: 'line-1', data: '2026-03-10', importo: -122, descrizione: 'pagamento FT-10' },
      { id: 'line-2', data: '2026-03-13', importo: -2.5, descrizione: 'commissioni' },
      { id: 'line-3', data: '2026-03-15', importo: 50, descrizione: 'bonifico in entrata' },
      { id: 'line-4', data: '2026-03-10', importo: -122, descrizione: 'pagamento FT-10' },
    ], ledger, { tolleranzaGiorni: 1 })

    expect(results.map((result) => result.stato)).toEqual([
      'matched',
      'matched',
      'unmatched_statement',
      'potential_duplicate',
    ])
    expect(results[0].scrittura?.id).toBe('tx-bank-1')
    expect(results[2].rigaEstratto?.id).toBe('line-3')
  })

  it('classifica come potenziale duplicato più scritture compatibili', () => {
    const duplicates = [
      ledger[0],
      { ...ledger[0], id: 'tx-bank-1-copy' },
    ]
    expect(matchBankStatement([
      { id: 'bank-1', data: '2026-03-10', importo: -122, descrizione: 'FT-10' },
    ], duplicates)[0].stato).toBe('potential_duplicate')
  })

  it('genera scritture in partita doppia per commissioni, addebiti e accrediti mancanti', () => {
    const results = matchBankStatement([
      { id: 'fee-1', data: '2026-03-12', importo: -2.5, descrizione: 'Commissioni bancarie' },
      { id: 'in-1', data: '2026-03-13', importo: 75.4, descrizione: 'Incasso cliente' },
    ], [])
    const drafts = createMissingLedgerDrafts(results, {
      banca: 'Banca c/c',
      costoAddebiti: 'Costi generici',
      ricavoAccrediti: 'Ricavi generici',
      commissioni: 'Spese bancarie',
    })

    expect(drafts).toHaveLength(2)
    expect(drafts[0].movimenti).toEqual([
      { conto: 'Banca c/c', descrizione: 'Commissioni bancarie', gestione: '', dare: 0, avere: 2.5 },
      { conto: 'Spese bancarie', descrizione: 'Commissioni bancarie', gestione: '', dare: 2.5, avere: 0 },
    ])
    expect(drafts[1].movimenti.map(({ dare, avere }) => [dare, avere])).toEqual([[75.4, 0], [0, 75.4]])
    expect(drafts.every((draft) => draft.movimenti.reduce((sum, movement) => sum + movement.dare, 0)
      === draft.movimenti.reduce((sum, movement) => sum + movement.avere, 0))).toBe(true)
  })
})
