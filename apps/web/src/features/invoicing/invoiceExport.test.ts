import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { buildInvoiceExportZip, createExportCsv, formatExportNumber, getInvoiceExportDateRange } from './invoiceExport'

describe('esportazione ZIP per il commercialista', () => {
  it('crea un archivio ZIP navigabile con file CSV, XML e PDF in cartelle distinte', async () => {
    const archiveBytes = await buildInvoiceExportZip([
      { path: 'Fatture/XML/Fattura-2026-0001.xml', content: '<?xml version="1.0"?><Invoice />' },
      { path: 'Fatture/PDF/Fattura-2026-0001.pdf', content: 'JVBERi0xLjQ=', base64: true },
      { path: 'Riepiloghi/Incassi.csv', content: createExportCsv([['Data', 'Importo EUR'], ['2026-01-20', 122.5]]) },
      { path: 'Riepiloghi/Report-file.csv', content: 'File;Esito\r\nFatture/XML/Fattura-2026-0001.xml;Incluso' },
    ])
    const archive = await JSZip.loadAsync(archiveBytes)

    expect(Object.keys(archive.files).sort()).toEqual([
      'Fatture/',
      'Fatture/PDF/',
      'Fatture/PDF/Fattura-2026-0001.pdf',
      'Fatture/XML/',
      'Fatture/XML/Fattura-2026-0001.xml',
      'Riepiloghi/',
      'Riepiloghi/Incassi.csv',
      'Riepiloghi/Report-file.csv',
    ])
    expect(await archive.file('Riepiloghi/Incassi.csv')?.async('string')).toContain('122,50')
    expect(await archive.file('Fatture/PDF/Fattura-2026-0001.pdf')?.async('base64')).toBe('JVBERi0xLjQ=')
  })

  it('genera CSV separati da punto e virgola, decimali italiani e con testo non attendibile protetto', () => {
    expect(formatExportNumber(1234.5)).toBe('1.234,50')
    expect(createExportCsv([['Importo EUR', 'Descrizione'], [-22.75, '=HYPERLINK("https://example.test")']]))
      .toBe('\uFEFF"Importo EUR";"Descrizione"\r\n"-22,75";"\'=HYPERLINK(""https://example.test"")"')
  })

  it('calcola intervalli trimestrali, semestrali, annuali e personalizzati anche a cavallo d’anno', () => {
    expect(getInvoiceExportDateRange('quarter', 2025, 4, 1, '', '')).toEqual({ from: '2025-10-01', to: '2025-12-31' })
    expect(getInvoiceExportDateRange('semester', 2024, 1, 2, '', '')).toEqual({ from: '2024-07-01', to: '2024-12-31' })
    expect(getInvoiceExportDateRange('year', 2026, 1, 1, '', '')).toEqual({ from: '2026-01-01', to: '2026-12-31' })
    expect(getInvoiceExportDateRange('custom', 2026, 1, 1, '2025-12-31', '2026-01-02'))
      .toEqual({ from: '2025-12-31', to: '2026-01-02' })
  })

  it('rifiuta percorsi ZIP assoluti, Windows o contenenti segmenti parent', async () => {
    await expect(buildInvoiceExportZip([{ path: '../fuori.csv', content: 'no' }])).rejects.toThrow(/Percorso/)
    await expect(buildInvoiceExportZip([{ path: '/assoluto.csv', content: 'no' }])).rejects.toThrow(/Percorso/)
    await expect(buildInvoiceExportZip([{ path: 'C:/assoluto.csv', content: 'no' }])).rejects.toThrow(/Percorso/)
    await expect(buildInvoiceExportZip([{ path: 'Fatture\\fuori.csv', content: 'no' }])).rejects.toThrow(/Percorso/)
  })
})
