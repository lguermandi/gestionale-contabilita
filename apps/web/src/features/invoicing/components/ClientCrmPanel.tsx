import { useMemo } from 'react'
import type { InvoiceCustomer, IssuedInvoice } from '../../../domain/invoicing'
import { getClientHistory, getClientMetrics, type ClientQuote } from '../../../domain/clientBilling'

const numberIt = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const noQuotes: ClientQuote[] = []

interface ClientCrmPanelProps {
  customer: InvoiceCustomer
  invoices: IssuedInvoice[]
  fiscalYear: number
  noteDraft: string
  savingNotes: boolean
  noteError: string
  onNoteChange: (value: string) => void
  onSaveNotes: () => void
  onEdit: () => void
  onInvoicePdf: (invoice: IssuedInvoice) => void
  onInvoicePayments: (invoice: IssuedInvoice) => void
}

function Metric({ label, value, suffix }: { label: string; value: string; suffix?: string }) {
  return (
    <article className="border border-stone-200 bg-stone-50 p-4">
      <p className="text-xs uppercase tracking-wide text-stone-500">{label}</p>
      <p className="mt-2 text-xl font-semibold tabular-nums text-stone-950">{value}</p>
      {suffix && <p className="mt-1 text-xs text-stone-500">{suffix}</p>}
    </article>
  )
}

export function ClientCrmPanel({
  customer,
  invoices,
  fiscalYear,
  noteDraft,
  savingNotes,
  noteError,
  onNoteChange,
  onSaveNotes,
  onEdit,
  onInvoicePdf,
  onInvoicePayments,
}: ClientCrmPanelProps) {
  const metrics = useMemo(
    () => getClientMetrics(customer.id || '', invoices, noQuotes, fiscalYear),
    [customer.id, fiscalYear, invoices],
  )
  const history = useMemo(
    () => getClientHistory(customer.id || '', invoices, noQuotes),
    [customer.id, invoices],
  )
  const invoicesById = useMemo(() => new Map(invoices.map((invoice) => [invoice.id, invoice])), [invoices])

  return (
    <section className="mt-5 border border-stone-200 bg-white">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-200 p-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">Scheda cliente</p>
          <h2 className="mt-1 text-xl font-semibold text-stone-950">{customer.ragioneSociale}</h2>
        </div>
        <button type="button" className="min-h-9 border border-stone-300 px-3 text-sm font-medium text-stone-700 hover:bg-stone-50" onClick={onEdit}>Modifica anagrafica</button>
      </header>

      <div className="grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-3">
        <Metric label="Fatturato totale" value={numberIt.format(metrics.totalRevenue)} suffix="Imponibile · EUR" />
        <Metric label={`Fatturato ${fiscalYear}`} value={numberIt.format(metrics.fiscalYearRevenue)} suffix="Imponibile · EUR" />
        <Metric label="Fatture emesse" value={String(metrics.issuedInvoiceCount)} suffix={`Totale documenti · ${numberIt.format(metrics.issuedInvoiceAmount)} EUR`} />
        <Metric label="Incassato" value={numberIt.format(metrics.collectedAmount)} suffix="EUR" />
        <Metric label="Credito residuo" value={numberIt.format(metrics.outstandingAmount)} suffix="EUR" />
        <Metric label="Tempo medio d’incasso" value={metrics.averageCollectionDays === null ? '—' : numberIt.format(metrics.averageCollectionDays)} suffix="giorni dalla data fattura al saldo" />
        <Metric label="Preventivi inviati" value={String(metrics.quotesSentCount)} />
        <Metric label="Preventivi accettati" value={String(metrics.quotesAcceptedCount)} />
        <Metric label="Conversione preventivi" value={`${numberIt.format(metrics.quoteConversionRate)}%`} suffix={`${metrics.quotesConvertedCount} convertiti`} />
      </div>
      <p className="px-5 pb-4 text-xs text-stone-500">Il modulo preventivi non è presente in questa applicazione: i relativi indicatori sono a zero finché non sarà disponibile la gestione dei preventivi.</p>

      <div className="grid gap-5 border-t border-stone-200 p-5 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <section>
          <h3 className="mb-3 font-semibold text-stone-900">Note operative</h3>
          <textarea
            className="min-h-32 w-full border border-stone-300 p-3 text-sm focus:border-emerald-700 focus:outline-none"
            maxLength={2000}
            value={noteDraft}
            onChange={(event) => onNoteChange(event.target.value)}
            aria-label={`Note operative per ${customer.ragioneSociale}`}
          />
          {noteError && <p className="mt-2 text-sm text-rose-800" role="alert">{noteError}</p>}
          <button type="button" className="mt-3 min-h-10 bg-stone-950 px-4 text-sm font-medium text-white disabled:opacity-50" onClick={onSaveNotes} disabled={savingNotes}>
            {savingNotes ? 'Salvataggio…' : 'Salva note'}
          </button>
        </section>

        <section>
          <h3 className="mb-3 font-semibold text-stone-900">Storico cliente · importi EUR</h3>
          <ol className="max-h-[28rem] space-y-3 overflow-y-auto border-l border-stone-200 pl-4">
            {history.map((entry) => {
              const invoice = entry.relatedInvoiceId
                ? invoicesById.get(entry.relatedInvoiceId)
                : entry.type === 'invoice' ? invoicesById.get(entry.id) : undefined
              return (
                <li key={`${entry.type}:${entry.id}`} className="relative border-b border-stone-100 pb-3 last:border-0">
                  <span className="absolute -left-[1.3rem] top-1 size-2 rounded-full bg-emerald-700" />
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium text-stone-900">{entry.description}</p>
                      <p className="mt-1 text-xs text-stone-500">{new Date(`${entry.date}T00:00:00`).toLocaleDateString('it-IT')}{entry.status ? ` · ${entry.status}` : ''}</p>
                    </div>
                    <span className="text-sm tabular-nums text-stone-800">{numberIt.format(entry.amount)}</span>
                  </div>
                  {invoice && (
                    <div className="mt-2 flex gap-3 text-xs">
                      <button type="button" className="font-medium text-emerald-900 underline" onClick={() => onInvoicePdf(invoice)}>Apri PDF</button>
                      <button type="button" className="font-medium text-indigo-800 underline" onClick={() => onInvoicePayments(invoice)}>Pagamenti</button>
                    </div>
                  )}
                </li>
              )
            })}
            {!history.length && <li className="py-2 text-sm text-stone-500">Nessun preventivo, fattura o incasso registrato.</li>}
          </ol>
        </section>
      </div>
    </section>
  )
}
