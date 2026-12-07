import { useState, type FormEvent } from 'react'
import {
  fetchInvoiceExportPage,
  type InvoiceExportDocument,
  type InvoiceExportPage,
} from '../../../api/ledgerApi'
import type { LedgerTransaction } from '../../../domain/accounting'
import type { IssuedInvoice } from '../../../domain/invoicing'
import type { CompanyProfile } from '../../../stores/profileStore'
import { buildFatturaPaXml } from '../fatturaPaXml'
import { createInvoicePdf } from '../invoicePdf'
import {
  buildInvoiceExportZip,
  createExportCsv,
  formatExportNumber,
  getInvoiceExportDateRange,
  type InvoiceExportPeriod,
  type InvoiceExportZipEntry,
} from '../invoiceExport'

const inputClass = 'min-h-10 w-full border border-stone-300 bg-white px-3 text-sm focus:border-emerald-700 focus:outline-none'

type FileResult = { path: string; status: 'Incluso' | 'Rigenerato' | 'Errore'; detail: string }

function safeFileName(value: string) {
  return Array.from(value, (character) => {
    const code = character.charCodeAt(0)
    if (code < 32 || code === 127 || '<>:"/\\|?*'.includes(character)) return '-'
    return character
  }).join('').replace(/[. ]+$/g, '') || 'senza-numero'
}

function amountSign(invoice: IssuedInvoice) {
  return invoice.documentType === 'TD04' ? -1 : 1
}

function invoiceCsvRows(documents: InvoiceExportDocument[]) {
  return [
    ['Numero', 'Data', 'Cliente', 'Tipo documento', 'Imponibile EUR', 'IVA EUR', 'Ritenuta EUR', 'Totale EUR', 'Stato'],
    ...documents.map(({ invoice }) => {
      const sign = amountSign(invoice)
      return [
        invoice.numero,
        invoice.data,
        invoice.cliente.ragioneSociale,
        invoice.documentType,
        invoice.totali.imponibile * sign,
        invoice.totali.iva * sign,
        invoice.totali.ritenuta * sign,
        invoice.totali.totale * sign,
        invoice.stato,
      ]
    }),
  ]
}

function paymentCsvRows(page?: InvoiceExportPage) {
  return [
    ['Data incasso', 'Numero fattura', 'Cliente', 'Importo EUR', 'Conto', 'ID fattura', 'ID movimento'],
    ...(page?.payments || []).map((payment) => [
      payment.date,
      payment.invoiceNumber,
      payment.clientName,
      payment.amount,
      payment.account,
      payment.invoiceId,
      payment.linkedTransactionId,
    ]),
  ]
}

function transactionCsvRows(transactions: LedgerTransaction[]) {
  return [
    ['Data', 'ID movimento', 'Conto', 'Descrizione', 'Gestione', 'Dare EUR', 'Avere EUR', 'Tipo documento', 'ID documento'],
    ...transactions.flatMap((transaction) => transaction.movimenti.map((movement) => {
      return [
        transaction.data,
        transaction.id,
        movement.conto,
        movement.descrizione,
        movement.gestione,
        movement.dare,
        movement.avere,
        transaction.relatedDocumentType || '',
        transaction.relatedDocumentId || '',
      ]
    })),
  ]
}

function addCsv(entries: InvoiceExportZipEntry[], path: string, rows: ReadonlyArray<ReadonlyArray<string | number>>) {
  entries.push({ path, content: createExportCsv(rows) })
}

interface InvoiceExportModalProps {
  token: string
  spreadsheetId: string
  year: number
  company: CompanyProfile
  onClose: () => void
  onSessionExpired: () => void
}

export function InvoiceExportModal({
  token,
  spreadsheetId,
  year: currentYear,
  company,
  onClose,
  onSessionExpired,
}: InvoiceExportModalProps) {
  const [period, setPeriod] = useState<InvoiceExportPeriod>('year')
  const [year, setYear] = useState(String(currentYear))
  const [quarter, setQuarter] = useState(1)
  const [semester, setSemester] = useState(1)
  const [customFrom, setCustomFrom] = useState(`${currentYear}-01-01`)
  const [customTo, setCustomTo] = useState(`${currentYear}-12-31`)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [downloadMessage, setDownloadMessage] = useState('')
  const [fileResults, setFileResults] = useState<FileResult[]>([])
  const [summary, setSummary] = useState<InvoiceExportPage['summary'] | null>(null)

  async function handleExport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const numericYear = Number(year)
    if (!/^\d{4}$/.test(year) || !Number.isInteger(numericYear) || numericYear < 1900 || numericYear > 9999) {
      setError('Inserisci un anno valido.')
      return
    }
    const { from, to } = getInvoiceExportDateRange(period, numericYear, quarter, semester, customFrom, customTo)
    if (!from || !to || from > to) {
      setError('L’intervallo di date personalizzato non è valido.')
      return
    }

    setBusy(true)
    setError('')
    setDownloadMessage('')
    setFileResults([])
    setSummary(null)
    try {
      const documents: InvoiceExportDocument[] = []
      let firstPage: InvoiceExportPage | undefined
      let offset = 0
      do {
        setProgress(`Recupero documenti · ${documents.length} fatture già lette`)
        const page = await fetchInvoiceExportPage(token, {
          dataDa: from,
          dataA: to,
          offset,
          limit: 10,
          includePdf: true,
          includeXml: true,
          entity: 'business',
        }, spreadsheetId)
        firstPage ||= page
        documents.push(...page.documents)
        const nextOffset = page.pagination.nextOffset
        if (nextOffset !== null && nextOffset <= offset) {
          throw new Error('La paginazione dell’export non avanza; generazione interrotta per evitare duplicati.')
        }
        offset = nextOffset ?? -1
      } while (offset >= 0)

      const entries: InvoiceExportZipEntry[] = []
      const results: FileResult[] = []
      setSummary(firstPage?.summary || {
        invoiceCount: 0,
        issuedAmount: 0,
        taxableAmount: 0,
        collectedAmount: 0,
        outstandingAmount: 0,
      })

      for (const [index, document] of documents.entries()) {
        const invoice = document.invoice
        const yearFolder = invoice.data.slice(0, 4)
        const basename = `Fattura-${safeFileName(invoice.numero)}`
        setProgress(`Preparazione documenti · ${index + 1} di ${documents.length}`)

        const archivedPdfErrors = document.errors.filter((item) => item.format === 'pdf').map((item) => item.message)
        if (document.pdf?.base64) {
          const path = `Fatture/${yearFolder}/PDF/${basename}.pdf`
          entries.push({ path, content: document.pdf.base64, base64: true })
          results.push({ path, status: 'Incluso', detail: 'Recuperato da Drive' })
        } else {
          try {
            const pdfBytes = createInvoicePdf(invoice, company).output('arraybuffer')
            const path = `Fatture/${yearFolder}/PDF/${basename}.pdf`
            entries.push({ path, content: new Uint8Array(pdfBytes) })
            results.push({
              path,
              status: 'Rigenerato',
              detail: archivedPdfErrors.join(' · ') || (document.missing.includes('pdf') ? 'PDF non archiviato; generato dal documento' : 'PDF recuperabile solo tramite generazione locale'),
            })
          } catch (pdfError) {
            results.push({
              path: `Fatture/${yearFolder}/PDF/${basename}.pdf`,
              status: 'Errore',
              detail: pdfError instanceof Error ? pdfError.message : 'Generazione PDF non riuscita.',
            })
          }
        }

        const archivedXmlErrors = document.errors.filter((item) => item.format === 'xml').map((item) => item.message)
        if (document.xml?.base64) {
          const path = `Fatture/${yearFolder}/XML/${basename}.xml`
          entries.push({ path, content: document.xml.base64, base64: true })
          results.push({ path, status: 'Incluso', detail: 'Recuperato da Drive' })
        } else {
          try {
            const xml = buildFatturaPaXml(invoice, company)
            const path = `Fatture/${yearFolder}/XML/${basename}.xml`
            entries.push({ path, content: xml })
            results.push({
              path,
              status: 'Rigenerato',
              detail: archivedXmlErrors.join(' · ') || (document.missing.includes('xml') ? 'XML non archiviato; generato dal documento' : 'XML recuperabile solo tramite generazione locale'),
            })
          } catch (xmlError) {
            results.push({
              path: `Fatture/${yearFolder}/XML/${basename}.xml`,
              status: 'Errore',
              detail: xmlError instanceof Error ? xmlError.message : 'Generazione XML non riuscita.',
            })
          }
        }
      }

      const transactions = firstPage?.transactions || []
      addCsv(entries, 'Riepiloghi/Fatture-attive.csv', invoiceCsvRows(documents))
      addCsv(entries, 'Riepiloghi/Incassi.csv', paymentCsvRows(firstPage))
      addCsv(entries, 'Riepiloghi/Prima-Nota.csv', transactionCsvRows(transactions))
      results.push(
        { path: 'Riepiloghi/Fatture-attive.csv', status: 'Incluso', detail: `${documents.length} documenti` },
        { path: 'Riepiloghi/Incassi.csv', status: 'Incluso', detail: `${firstPage?.payments.length || 0} incassi nel periodo` },
        { path: 'Riepiloghi/Prima-Nota.csv', status: 'Incluso', detail: `${transactions.length} movimenti contabili` },
      )

      firstPage?.missingInvoiceIds.forEach((id) => {
        results.push({ path: id, status: 'Errore', detail: 'Fattura non trovata nell’intervallo richiesto.' })
      })
      entries.push({
        path: 'LEGGIMI.txt',
        content: [
          'Export ciclo attivo per il commercialista',
          `Periodo: ${from} - ${to}`,
          'I file CSV usano il separatore punto e virgola, decimali italiani con virgola e importi in EUR.',
          'Le note di credito sono rappresentate con importi negativi nel registro fatture.',
          'Il report Riepiloghi/Report-file.csv indica i file inclusi, rigenerati o non disponibili.',
          'I PDF sono copie di cortesia. L’XML FatturaPA va verificato rispetto al documento trasmesso.',
        ].join('\r\n'),
      })
      results.push({ path: 'LEGGIMI.txt', status: 'Incluso', detail: 'Descrizione formati e criteri' })
      entries.push({
        path: 'Riepiloghi/Report-file.csv',
        content: createExportCsv([
          ['File', 'Esito', 'Dettaglio'],
          ...results.map((result) => [result.path, result.status, result.detail]),
        ]),
      })
      results.push({ path: 'Riepiloghi/Report-file.csv', status: 'Incluso', detail: `${results.length} voci rendicontate` })

      setProgress('Creazione archivio ZIP…')
      const zipBytes = await buildInvoiceExportZip(entries)
      const zipBuffer = new ArrayBuffer(zipBytes.byteLength)
      new Uint8Array(zipBuffer).set(zipBytes)
      const zipBlob = new Blob([zipBuffer], { type: 'application/zip' })
      const url = URL.createObjectURL(zipBlob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `Fatture-${from}-al-${to}.zip`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setFileResults(results)
      setDownloadMessage(`Archivio creato: ${documents.length} fatture, ${results.filter((result) => result.status === 'Errore').length} file non disponibili.`)
      setProgress('')
    } catch (exportError) {
      const text = exportError instanceof Error ? exportError.message : 'Esportazione ZIP non riuscita.'
      if (text.includes('SESSION_EXPIRED')) onSessionExpired()
      setError(text)
      setProgress('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-40 grid place-items-center overflow-y-auto bg-slate-950/60 p-4" role="presentation">
      <form onSubmit={(event) => void handleExport(event)} className="my-auto max-h-[92vh] w-full max-w-3xl overflow-y-auto bg-white p-6 shadow-xl" role="dialog" aria-modal="true" aria-labelledby="invoice-export-title">
        <header className="mb-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">Ciclo attivo</p>
            <h2 id="invoice-export-title" className="mt-1 text-xl font-semibold text-stone-950">Esportazione ZIP per il commercialista</h2>
            <p className="mt-2 text-sm text-stone-600">Include XML, PDF e prospetti CSV del periodo. I documenti mancanti vengono rigenerati quando possibile.</p>
          </div>
          <button type="button" className="size-9 text-xl text-stone-500 hover:bg-stone-100 disabled:opacity-50" aria-label="Chiudi" onClick={onClose} disabled={busy}>×</button>
        </header>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-stone-700">Periodo
            <select className={`${inputClass} mt-1`} value={period} onChange={(event) => setPeriod(event.target.value as InvoiceExportPeriod)}>
              <option value="quarter">Trimestre</option><option value="semester">Semestre</option><option value="year">Anno</option><option value="custom">Intervallo personalizzato</option>
            </select>
          </label>
          {period !== 'custom' && (
            <label className="text-sm text-stone-700">Anno
              <input className={`${inputClass} mt-1`} type="number" min="1900" max="9999" value={year} onChange={(event) => setYear(event.target.value)} required />
            </label>
          )}
          {period === 'quarter' && (
            <label className="text-sm text-stone-700">Trimestre
              <select className={`${inputClass} mt-1`} value={quarter} onChange={(event) => setQuarter(Number(event.target.value))}>
                {[1, 2, 3, 4].map((item) => <option key={item} value={item}>{item}° trimestre</option>)}
              </select>
            </label>
          )}
          {period === 'semester' && (
            <label className="text-sm text-stone-700">Semestre
              <select className={`${inputClass} mt-1`} value={semester} onChange={(event) => setSemester(Number(event.target.value))}>
                <option value={1}>Primo semestre</option><option value={2}>Secondo semestre</option>
              </select>
            </label>
          )}
          {period === 'custom' && (
            <>
              <label className="text-sm text-stone-700">Data iniziale
                <input className={`${inputClass} mt-1`} type="date" value={customFrom} onChange={(event) => setCustomFrom(event.target.value)} required />
              </label>
              <label className="text-sm text-stone-700">Data finale
                <input className={`${inputClass} mt-1`} type="date" value={customTo} onChange={(event) => setCustomTo(event.target.value)} required />
              </label>
            </>
          )}
        </div>
        <p className="mt-3 text-xs text-stone-500">Prospetti in EUR · CSV con separatore ; e virgola decimale · PDF di cortesia</p>

        {error && <p className="mt-4 border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800" role="alert">{error}</p>}
        {progress && <p className="mt-4 text-sm text-stone-700" role="status">{progress}</p>}
        {downloadMessage && <p className="mt-4 border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900" role="status">{downloadMessage}</p>}
        {summary && <p className="mt-3 text-xs text-stone-600">Riepilogo: {summary.invoiceCount} fatture · totale {formatExportNumber(summary.issuedAmount)} EUR · incassato {formatExportNumber(summary.collectedAmount)} EUR</p>}
        {fileResults.length > 0 && (
          <section className="mt-4 max-h-56 overflow-y-auto border border-stone-200">
            <h3 className="sticky top-0 border-b border-stone-200 bg-stone-50 px-3 py-2 text-sm font-semibold">Report file ({fileResults.length})</h3>
            <ul className="divide-y divide-stone-100 text-xs">
              {fileResults.map((result, index) => (
                <li key={`${result.path}-${index}`} className="grid gap-1 px-3 py-2 sm:grid-cols-[minmax(0,1.3fr)_auto_minmax(0,1fr)]">
                  <span className="break-all text-stone-700">{result.path}</span>
                  <span className={result.status === 'Errore' ? 'font-semibold text-rose-800' : result.status === 'Rigenerato' ? 'font-semibold text-amber-800' : 'font-semibold text-emerald-800'}>{result.status}</span>
                  <span className="text-stone-500">{result.detail}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <footer className="mt-6 flex flex-wrap justify-end gap-3 border-t border-stone-200 pt-4">
          <button type="button" className="min-h-10 border border-stone-300 px-4 text-sm text-stone-700 disabled:opacity-50" onClick={onClose} disabled={busy}>Chiudi</button>
          <button type="submit" className="min-h-10 bg-stone-950 px-5 text-sm font-semibold text-white disabled:opacity-50" disabled={busy}>
            {busy ? 'Esportazione…' : 'Genera e scarica ZIP'}
          </button>
        </footer>
      </form>
    </div>
  )
}
