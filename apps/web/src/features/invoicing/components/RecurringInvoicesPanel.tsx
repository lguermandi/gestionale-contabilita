import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  confirmRecurringInvoiceDraft,
  deleteRecurringInvoiceDraft,
  deleteRecurringInvoiceRule,
  fetchDueRecurringInvoices,
  fetchRecurringInvoiceDrafts,
  fetchRecurringInvoiceRules,
  runRecurringInvoices,
  saveRecurringInvoiceRule,
  type ChartOfAccount,
  type RecurringInvoiceDraftRecord,
} from '../../../api/ledgerApi'
import type { RecurringInvoiceRule, RecurringFrequency } from '../../../domain/clientBilling'
import type { InvoiceCustomer } from '../../../domain/invoicing'
import type { CompanyProfile } from '../../../stores/profileStore'

const inputClass = 'min-h-10 w-full border border-stone-300 bg-white px-3 text-sm focus:border-emerald-700 focus:outline-none'
const numberIt = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const frequencies: Array<{ value: RecurringFrequency; label: string }> = [
  { value: 'monthly', label: 'Mensile' },
  { value: 'quarterly', label: 'Trimestrale' },
  { value: 'semiannual', label: 'Semestrale' },
  { value: 'annual', label: 'Annuale' },
]

function createId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16)
    return (character === 'x' ? random : (random & 0x3) | 0x8).toString(16)
  })
}

function localDate() {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function createRule(customer: InvoiceCustomer | undefined, company: CompanyProfile): RecurringInvoiceRule {
  const atecoCode = company.attivitaAteco?.[0]?.codice || company.ateco || ''
  return {
    id: createId(),
    clientId: customer?.id || '',
    cliente: customer || {
      ragioneSociale: '',
      indirizzo: '',
      partitaIva: '',
      email: '',
    },
    frequency: 'monthly',
    issueDay: 1,
    startDate: localDate(),
    status: 'active',
    linee: [{
      id: createId(),
      descrizione: '',
      quantita: 1,
      prezzoUnitario: 0,
      revenueAccount: company.conti.ricavi,
      atecoCode,
      vatRate: company.regimeFiscale === 'RF19' ? 0 : 22,
    }],
    revenueAccount: company.conti.ricavi,
    atecoCode,
    regimeFiscale: company.regimeFiscale || 'RF01',
    documentType: 'TD01',
    bolloRiaddebitatoAlCliente: false,
    aliquotaCassa: 0,
    ritenutaAttiva: false,
    aliquotaRitenuta: 0,
    conti: { ...company.conti },
    pagamento: { metodo: '', scadenza: '', incassata: false },
    generationMode: 'draft',
  }
}

interface RecurringInvoicesPanelProps {
  token: string
  spreadsheetId: string
  customers: InvoiceCustomer[]
  company: CompanyProfile
  accounts: ChartOfAccount[]
  onSessionExpired: () => void
}

export function RecurringInvoicesPanel({
  token,
  spreadsheetId,
  customers,
  company,
  accounts,
  onSessionExpired,
}: RecurringInvoicesPanelProps) {
  const [rules, setRules] = useState<RecurringInvoiceRule[]>([])
  const [drafts, setDrafts] = useState<RecurringInvoiceDraftRecord[]>([])
  const [dueCount, setDueCount] = useState(0)
  const [asOfDate, setAsOfDate] = useState(localDate)
  const [editingRule, setEditingRule] = useState<RecurringInvoiceRule | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [running, setRunning] = useState(false)
  const [busyDraftId, setBusyDraftId] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function reload() {
    const [nextRules, nextDrafts, due] = await Promise.all([
      fetchRecurringInvoiceRules(token, spreadsheetId),
      fetchRecurringInvoiceDrafts(token, spreadsheetId),
      fetchDueRecurringInvoices(token, asOfDate, spreadsheetId),
    ])
    setRules(nextRules)
    setDrafts(nextDrafts)
    setDueCount(due.length)
  }

  useEffect(() => {
    let cancelled = false
    Promise.all([
      fetchRecurringInvoiceRules(token, spreadsheetId),
      fetchRecurringInvoiceDrafts(token, spreadsheetId),
      fetchDueRecurringInvoices(token, asOfDate, spreadsheetId),
    ]).then(([nextRules, nextDrafts, due]) => {
      if (cancelled) return
      setRules(nextRules)
      setDrafts(nextDrafts)
      setDueCount(due.length)
      setError('')
    }).catch((loadError: unknown) => {
      if (cancelled) return
      const text = loadError instanceof Error ? loadError.message : 'Impossibile caricare le ricorrenze.'
      if (text.includes('SESSION_EXPIRED')) onSessionExpired()
      setError(text)
    }).finally(() => {
      if (!cancelled) setLoading(false)
    })
    return () => { cancelled = true }
  }, [asOfDate, onSessionExpired, spreadsheetId, token])

  const activeCount = useMemo(() => rules.filter((rule) => rule.status === 'active').length, [rules])

  function errorMessage(error: unknown, fallback: string) {
    const text = error instanceof Error ? error.message : fallback
    if (text.includes('SESSION_EXPIRED')) onSessionExpired()
    return text
  }

  function updateRule<K extends keyof RecurringInvoiceRule>(key: K, value: RecurringInvoiceRule[K]) {
    setEditingRule((current) => current && ({ ...current, [key]: value }))
  }

  function selectRuleCustomer(customerId: string) {
    const customer = customers.find((item) => item.id === customerId)
    setEditingRule((current) => current && ({
      ...current,
      clientId: customerId,
      cliente: customer || current.cliente,
    }))
  }

  function updateRuleLine(index: number, key: 'descrizione' | 'quantita' | 'prezzoUnitario' | 'revenueAccount' | 'atecoCode' | 'vatRate' | 'discountPercent', value: string) {
    setEditingRule((current) => current && ({
      ...current,
      linee: current.linee.map((line, lineIndex) => lineIndex !== index ? line : ({
        ...line,
        [key]: ['quantita', 'prezzoUnitario', 'vatRate', 'discountPercent'].includes(key)
          ? value === '' && key === 'discountPercent' ? undefined : Number(value)
          : value,
      })),
    }))
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editingRule) return
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const saved = await saveRecurringInvoiceRule(token, editingRule, spreadsheetId)
      setRules((current) => [...current.filter((item) => item.id !== saved.id), saved]
        .sort((left, right) => left.cliente.ragioneSociale.localeCompare(right.cliente.ragioneSociale, 'it')))
      setEditingRule(null)
      setMessage('Regola ricorrente salvata.')
      await reload()
    } catch (saveError) {
      setError(errorMessage(saveError, 'Salvataggio della regola non riuscito.'))
    } finally {
      setSaving(false)
    }
  }

  async function handleRun() {
    setRunning(true)
    setError('')
    setMessage('')
    try {
      const result = await runRecurringInvoices(token, asOfDate, spreadsheetId)
      setMessage(`${result.createdDrafts.length} bozze create, ${result.issuedInvoices.length} fatture emesse.${result.errors.length ? ` ${result.errors.length} operazioni richiedono attenzione.` : ''}`)
      if (result.errors.length) setError(result.errors.map((item) => item.message).join(' · '))
      await reload()
    } catch (runError) {
      setError(errorMessage(runError, 'Esecuzione delle ricorrenze non riuscita.'))
    } finally {
      setRunning(false)
    }
  }

  async function handleRuleStatus(rule: RecurringInvoiceRule, status: RecurringInvoiceRule['status']) {
    setError('')
    try {
      const saved = await saveRecurringInvoiceRule(token, { ...rule, status }, spreadsheetId)
      setRules((current) => current.map((item) => item.id === saved.id ? saved : item))
      setMessage(status === 'paused' ? 'Regola messa in pausa.' : 'Regola riattivata.')
      await reload()
    } catch (statusError) {
      setError(errorMessage(statusError, 'Aggiornamento della regola non riuscito.'))
    }
  }

  async function handleDeleteRule(rule: RecurringInvoiceRule) {
    if (!window.confirm(`Eliminare la regola di ${rule.cliente.ragioneSociale}?`)) return
    setError('')
    try {
      await deleteRecurringInvoiceRule(token, rule.id, spreadsheetId)
      setRules((current) => current.filter((item) => item.id !== rule.id))
      setMessage('Regola eliminata.')
    } catch (deleteError) {
      setError(errorMessage(deleteError, 'Eliminazione della regola non riuscita.'))
    }
  }

  async function handleDraftIssue(draft: RecurringInvoiceDraftRecord) {
    setBusyDraftId(draft.id)
    setError('')
    try {
      await confirmRecurringInvoiceDraft(token, draft.id, spreadsheetId)
      setMessage(`Fattura ricorrente del periodo ${draft.period} emessa.`)
      await reload()
    } catch (issueError) {
      setError(errorMessage(issueError, 'Emissione della fattura ricorrente non riuscita.'))
      try {
        await reload()
      } catch (reloadError) {
        setError(`${errorMessage(reloadError, 'Impossibile aggiornare le bozze.')} · ${errorMessage(issueError, 'Emissione non riuscita.')}`)
      }
    } finally {
      setBusyDraftId('')
    }
  }

  async function handleDraftDiscard(draft: RecurringInvoiceDraftRecord) {
    setBusyDraftId(draft.id)
    setError('')
    try {
      await deleteRecurringInvoiceDraft(token, draft.id, spreadsheetId)
      setMessage(`Periodo ${draft.period} scartato; non verrà rigenerato automaticamente.`)
      await reload()
    } catch (discardError) {
      setError(errorMessage(discardError, 'Scarto della bozza non riuscito.'))
    } finally {
      setBusyDraftId('')
    }
  }

  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4 border border-stone-200 bg-white p-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">Ciclo attivo</p>
          <h2 className="mt-1 text-2xl font-semibold text-stone-950">Fatturazione ricorrente</h2>
          <p className="mt-2 text-sm text-stone-600">{activeCount} regole attive · {drafts.length} bozze/attività pendenti</p>
        </div>
        <button type="button" className="min-h-10 bg-stone-950 px-4 text-sm font-medium text-white hover:bg-emerald-900 disabled:opacity-50" onClick={() => setEditingRule(createRule(customers[0], company))} disabled={!customers.length}>Nuova regola</button>
      </header>

      <section className="border border-emerald-200 bg-emerald-50 p-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h3 className="font-semibold text-emerald-950">Ricorrenze maturate</h3>
            <p className="mt-1 text-sm text-emerald-900">{dueCount} emissioni da generare fino alla data selezionata. Le regole automatiche restano in attesa di conferma.</p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm text-stone-700">Data di controllo
              <input className={`${inputClass} mt-1`} type="date" value={asOfDate} onChange={(event) => setAsOfDate(event.target.value)} />
            </label>
            <button type="button" className="min-h-10 bg-emerald-900 px-4 text-sm font-medium text-white disabled:opacity-50" onClick={() => void handleRun()} disabled={running || loading || dueCount === 0}>
              {running ? 'Generazione…' : 'Genera bozze maturate'}
            </button>
          </div>
        </div>
      </section>

      {message && <p className="border border-stone-200 bg-white p-3 text-sm text-stone-800" role="status">{message}</p>}
      {error && <p className="border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800" role="alert">{error}</p>}

      {editingRule && (
        <form onSubmit={(event) => void handleSave(event)} className="space-y-5 border border-stone-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-lg font-semibold text-stone-950">{rules.some((rule) => rule.id === editingRule.id) ? 'Modifica regola' : 'Nuova regola ricorrente'}</h3>
            <button type="button" className="text-sm font-medium text-stone-600 underline" onClick={() => setEditingRule(null)}>Annulla</button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-sm text-stone-700 sm:col-span-2">Cliente
              <select className={`${inputClass} mt-1`} value={editingRule.clientId} onChange={(event) => selectRuleCustomer(event.target.value)} required>
                <option value="">Seleziona cliente</option>
                {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.ragioneSociale}</option>)}
              </select>
            </label>
            <label className="text-sm text-stone-700">Frequenza
              <select className={`${inputClass} mt-1`} value={editingRule.frequency} onChange={(event) => updateRule('frequency', event.target.value as RecurringFrequency)}>
                {frequencies.map((frequency) => <option key={frequency.value} value={frequency.value}>{frequency.label}</option>)}
              </select>
            </label>
            <label className="text-sm text-stone-700">Giorno emissione
              <input className={`${inputClass} mt-1`} type="number" min="1" max="31" value={editingRule.issueDay} onChange={(event) => updateRule('issueDay', Number(event.target.value))} required />
            </label>
            <label className="text-sm text-stone-700">Inizio
              <input className={`${inputClass} mt-1`} type="date" value={editingRule.startDate} onChange={(event) => updateRule('startDate', event.target.value)} required />
            </label>
            <label className="text-sm text-stone-700">Fine (opzionale)
              <input className={`${inputClass} mt-1`} type="date" value={editingRule.endDate || ''} onChange={(event) => updateRule('endDate', event.target.value || undefined)} />
            </label>
            <label className="text-sm text-stone-700">Occorrenze massime
              <input className={`${inputClass} mt-1`} type="number" min="1" step="1" value={editingRule.maxOccurrences ?? ''} onChange={(event) => updateRule('maxOccurrences', event.target.value ? Number(event.target.value) : undefined)} />
            </label>
            <label className="text-sm text-stone-700">Generazione
              <select className={`${inputClass} mt-1`} value={editingRule.generationMode} onChange={(event) => updateRule('generationMode', event.target.value as RecurringInvoiceRule['generationMode'])}>
                <option value="draft">Bozza da revisionare</option>
                <option value="auto_issue">Emissione con conferma</option>
              </select>
            </label>
            <label className="text-sm text-stone-700">Stato regola
              <select className={`${inputClass} mt-1`} value={editingRule.status} onChange={(event) => updateRule('status', event.target.value as RecurringInvoiceRule['status'])}>
                <option value="active">Attiva</option><option value="paused">In pausa</option><option value="completed">Completata</option>
              </select>
            </label>
            <label className="text-sm text-stone-700">Regime fiscale
              <select className={`${inputClass} mt-1`} value={editingRule.regimeFiscale} onChange={(event) => updateRule('regimeFiscale', event.target.value)}>
                {['RF01', 'RF02', 'RF04', 'RF05', 'RF06', 'RF19'].map((regime) => <option key={regime}>{regime}</option>)}
              </select>
            </label>
            <label className="text-sm text-stone-700">Tipo documento
              <select className={`${inputClass} mt-1`} value={editingRule.documentType || 'TD01'} onChange={(event) => updateRule('documentType', event.target.value as RecurringInvoiceRule['documentType'])}>
                <option value="TD01">TD01 · Fattura</option><option value="TD24">TD24 · Fattura differita</option>
              </select>
            </label>
          </div>

          <section className="overflow-x-auto border border-stone-200">
            <h4 className="border-b border-stone-200 bg-stone-50 px-4 py-3 font-medium">Righe ricorrenti</h4>
            <table className="w-full min-w-[880px] text-left text-sm">
              <thead className="bg-slate-100 text-xs uppercase text-stone-500"><tr><th className="p-2">Descrizione</th><th className="p-2">Conto ricavo</th><th className="p-2">ATECO</th><th className="p-2 text-right">Q.tà</th><th className="p-2 text-right">Prezzo</th><th className="p-2 text-right">Sconto %</th><th className="p-2 text-right">IVA %</th><th className="p-2"><span className="sr-only">Rimuovi</span></th></tr></thead>
              <tbody className="divide-y divide-stone-100">
                {editingRule.linee.map((line, index) => (
                  <tr key={line.id}>
                    <td className="p-2"><input className={inputClass} aria-label="Descrizione riga ricorrente" value={line.descrizione} onChange={(event) => updateRuleLine(index, 'descrizione', event.target.value)} required /></td>
                    <td className="p-2"><select className={inputClass} aria-label="Conto ricavo" value={line.revenueAccount} onChange={(event) => updateRuleLine(index, 'revenueAccount', event.target.value)} required>
                      <option value="">Seleziona conto</option>{accounts.filter((account) => account.tipo.toLowerCase() === 'ricavo').map((account) => <option key={account.codice} value={account.descrizione}>{account.codice} · {account.descrizione}</option>)}
                      {line.revenueAccount && !accounts.some((account) => account.descrizione === line.revenueAccount) && <option value={line.revenueAccount}>{line.revenueAccount}</option>}
                    </select></td>
                    <td className="p-2"><input className={inputClass} aria-label="Codice ATECO" value={line.atecoCode} onChange={(event) => updateRuleLine(index, 'atecoCode', event.target.value)} required /></td>
                    <td className="p-2"><input className={`${inputClass} text-right tabular-nums`} aria-label="Quantità riga" type="number" min="0.01" step="0.01" value={line.quantita} onChange={(event) => updateRuleLine(index, 'quantita', event.target.value)} required /></td>
                    <td className="p-2"><input className={`${inputClass} text-right tabular-nums`} aria-label="Prezzo unitario riga" type="number" min="0" step="0.01" value={line.prezzoUnitario} onChange={(event) => updateRuleLine(index, 'prezzoUnitario', event.target.value)} required /></td>
                    <td className="p-2"><input className={`${inputClass} text-right tabular-nums`} aria-label="Sconto percentuale riga" type="number" min="0" max="100" step="0.01" value={line.discountPercent ?? ''} onChange={(event) => updateRuleLine(index, 'discountPercent', event.target.value)} /></td>
                    <td className="p-2"><input className={`${inputClass} text-right tabular-nums`} aria-label="Aliquota IVA riga" type="number" min="0" max="100" step="0.1" value={line.vatRate} onChange={(event) => updateRuleLine(index, 'vatRate', event.target.value)} required /></td>
                    <td className="p-2"><button type="button" aria-label="Rimuovi riga" className="size-9 text-lg text-stone-500 disabled:opacity-30" disabled={editingRule.linee.length <= 1} onClick={() => updateRule('linee', editingRule.linee.filter((_, lineIndex) => lineIndex !== index))}>×</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button type="button" className="w-full border-t border-stone-200 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50" onClick={() => updateRule('linee', [...editingRule.linee, {
              id: createId(),
              descrizione: '',
              quantita: 1,
              prezzoUnitario: 0,
              revenueAccount: editingRule.revenueAccount || company.conti.ricavi,
              atecoCode: editingRule.atecoCode || company.attivitaAteco?.[0]?.codice || company.ateco || '',
              vatRate: editingRule.regimeFiscale === 'RF19' ? 0 : 22,
            }])}>Aggiungi riga</button>
          </section>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-sm text-stone-700">Rivalsa / cassa previdenziale %
              <input className={`${inputClass} mt-1`} type="number" min="0" max="100" step="0.01" value={editingRule.aliquotaCassa || 0} onChange={(event) => updateRule('aliquotaCassa', Number(event.target.value))} />
            </label>
            <label className="text-sm text-stone-700">Tipo di rivalsa
              <select className={`${inputClass} mt-1`} value={editingRule.contributionType || ''} onChange={(event) => {
                const contributionType = (event.target.value || undefined) as RecurringInvoiceRule['contributionType']
                updateRule('contributionType', contributionType)
                updateRule('contributionCode', contributionType === 'gestione_separata'
                  ? 'TC22'
                  : contributionType === 'cassa_previdenziale' ? editingRule.contributionCode : undefined)
              }}>
                <option value="">Nessuna</option><option value="gestione_separata">Gestione Separata INPS</option><option value="cassa_previdenziale">Cassa previdenziale</option>
              </select>
            </label>
            {editingRule.contributionType === 'cassa_previdenziale' && (editingRule.aliquotaCassa || 0) > 0 && (
              <label className="text-sm text-stone-700">Codice cassa FatturaPA
                <select className={`${inputClass} mt-1`} value={editingRule.contributionCode || ''} onChange={(event) => updateRule('contributionCode', event.target.value)}>
                  <option value="">Seleziona codice cassa</option>
                  {Array.from({ length: 22 }, (_, index) => `TC${String(index + 1).padStart(2, '0')}`).map((code) => <option key={code}>{code}</option>)}
                </select>
              </label>
            )}
            <label className="text-sm text-stone-700">Ritenuta %
              <input className={`${inputClass} mt-1`} type="number" min="0" max="100" step="0.01" value={editingRule.aliquotaRitenuta || 0} onChange={(event) => updateRule('aliquotaRitenuta', Number(event.target.value))} />
            </label>
            <label className="flex items-center gap-2 self-end pb-3 text-sm text-stone-700">
              <input type="checkbox" checked={editingRule.ritenutaAttiva || false} onChange={(event) => updateRule('ritenutaAttiva', event.target.checked)} />
              Applica ritenuta
            </label>
            <label className="flex items-center gap-2 self-end pb-3 text-sm text-stone-700">
              <input type="checkbox" checked={editingRule.bolloRiaddebitatoAlCliente || false} onChange={(event) => {
                const checked = event.target.checked
                updateRule('bolloRiaddebitatoAlCliente', checked)
                updateRule('marcaDaBollo', { addebitata: checked, dovuta: true, importo: editingRule.marcaDaBollo?.importo || 2, identificativo: editingRule.marcaDaBollo?.identificativo || '' })
              }} />
              Ri-addebita il bollo al cliente
            </label>
            <label className="flex items-center gap-2 self-end pb-3 text-sm text-stone-700">
              <input type="checkbox" checked={editingRule.marcaDaBollo?.dovuta || false} onChange={(event) => updateRule('marcaDaBollo', {
                addebitata: editingRule.bolloRiaddebitatoAlCliente || false,
                dovuta: event.target.checked,
                importo: editingRule.marcaDaBollo?.importo || 2,
                identificativo: editingRule.marcaDaBollo?.identificativo || '',
              })} />
              Marca da bollo dovuta
            </label>
            {(editingRule.marcaDaBollo?.dovuta || editingRule.bolloRiaddebitatoAlCliente) && (
              <label className="text-sm text-stone-700">Importo bollo (EUR)
                <input className={`${inputClass} mt-1 text-right tabular-nums`} type="number" min="0.01" step="0.01" value={editingRule.marcaDaBollo?.importo || 2} onChange={(event) => updateRule('marcaDaBollo', {
                  addebitata: editingRule.bolloRiaddebitatoAlCliente || false,
                  dovuta: true,
                  importo: Number(event.target.value),
                  identificativo: editingRule.marcaDaBollo?.identificativo || '',
                })} />
              </label>
            )}
            <label className="text-sm text-stone-700">Metodo di pagamento
              <input className={`${inputClass} mt-1`} value={editingRule.pagamento?.metodo || ''} onChange={(event) => updateRule('pagamento', { ...(editingRule.pagamento || { scadenza: '', incassata: false }), metodo: event.target.value })} />
            </label>
            <label className="text-sm text-stone-700">Scadenza pagamento
              <input className={`${inputClass} mt-1`} type="date" value={editingRule.pagamento?.scadenza || ''} onChange={(event) => updateRule('pagamento', { ...(editingRule.pagamento || { metodo: '', incassata: false }), scadenza: event.target.value })} />
            </label>
            <label className="text-sm text-stone-700 sm:col-span-2">Note in fattura
              <input className={`${inputClass} mt-1`} maxLength={500} value={editingRule.note || ''} onChange={(event) => updateRule('note', event.target.value)} />
            </label>
          </div>
          <p className="text-xs text-stone-500">I prezzi sono importi unitari in EUR. Gli importi delle tabelle sono mostrati in formato italiano; lo sconto di riga è percentuale.</p>
          <button type="submit" className="min-h-10 bg-stone-950 px-5 text-sm font-semibold text-white disabled:opacity-50" disabled={saving || !customers.length}>{saving ? 'Salvataggio…' : 'Salva regola'}</button>
        </form>
      )}

      <section className="border border-stone-200 bg-white">
        <div className="border-b border-stone-200 px-5 py-4"><h3 className="font-semibold text-stone-950">Regole attive e in pausa</h3></div>
        {loading ? <p className="p-5 text-sm text-stone-500">Caricamento…</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[800px] text-left text-sm">
              <thead className="bg-slate-100 text-xs uppercase text-stone-500"><tr><th className="px-4 py-3">Cliente</th><th className="px-4 py-3">Frequenza</th><th className="px-4 py-3">Pianificazione</th><th className="px-4 py-3">Importo base (EUR)</th><th className="px-4 py-3">Stato</th><th className="px-4 py-3">Generazione</th><th className="px-4 py-3">Azioni</th></tr></thead>
              <tbody className="divide-y divide-stone-100">
                {rules.map((rule) => (
                  <tr key={rule.id}>
                    <td className="px-4 py-3 font-medium">{rule.cliente.ragioneSociale}</td>
                    <td className="px-4 py-3">{frequencies.find((frequency) => frequency.value === rule.frequency)?.label}</td>
                    <td className="px-4 py-3">Giorno {rule.issueDay} · dal {new Date(`${rule.startDate}T00:00:00`).toLocaleDateString('it-IT')}{rule.endDate ? ` al ${new Date(`${rule.endDate}T00:00:00`).toLocaleDateString('it-IT')}` : ''}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{numberIt.format(rule.linee.reduce((sum, line) => sum + line.quantita * line.prezzoUnitario, 0))}</td>
                    <td className="px-4 py-3">{rule.status === 'active' ? 'Attiva' : rule.status === 'paused' ? 'In pausa' : 'Completata'}</td>
                    <td className="px-4 py-3">{rule.generationMode === 'draft' ? 'Bozza' : 'Conferma richiesta'}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-3">
                        <button type="button" className="font-medium text-emerald-900 underline" onClick={() => setEditingRule(rule)}>Modifica</button>
                        {rule.status !== 'completed' && <button type="button" className="font-medium text-indigo-800 underline" onClick={() => void handleRuleStatus(rule, rule.status === 'paused' ? 'active' : 'paused')}>{rule.status === 'paused' ? 'Riattiva' : 'Pausa'}</button>}
                        <button type="button" className="font-medium text-rose-800 underline" onClick={() => void handleDeleteRule(rule)}>Elimina</button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!rules.length && <tr><td className="px-5 py-8 text-center text-stone-500" colSpan={7}>Nessuna regola ricorrente configurata.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="border border-stone-200 bg-white">
        <div className="border-b border-stone-200 px-5 py-4"><h3 className="font-semibold text-stone-950">Bozze e conferme di emissione</h3></div>
        <div className="divide-y divide-stone-100">
          {drafts.map((draft) => (
            <article key={draft.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="font-medium text-stone-900">{draft.invoice.cliente.ragioneSociale} · periodo {draft.period}</p>
                <p className="mt-1 text-xs text-stone-500">{draft.invoice.linee.map((line) => line.descrizione).join(', ')} · {draft.status === 'bozza' ? 'Bozza da revisionare' : draft.status === 'in_attesa_conferma' ? 'In attesa di conferma' : draft.status === 'errore_emissione' ? `Errore: ${draft.error}` : draft.status}</p>
              </div>
              <div className="flex gap-3">
                {['bozza', 'in_attesa_conferma', 'errore_emissione'].includes(draft.status) && <button type="button" className="font-medium text-emerald-900 underline disabled:opacity-50" disabled={busyDraftId === draft.id} onClick={() => void handleDraftIssue(draft)}>{busyDraftId === draft.id ? 'Emissione…' : 'Conferma ed emetti'}</button>}
                {draft.status !== 'in_emissione' && <button type="button" className="font-medium text-rose-800 underline disabled:opacity-50" disabled={busyDraftId === draft.id} onClick={() => void handleDraftDiscard(draft)}>Scarta periodo</button>}
              </div>
            </article>
          ))}
          {!drafts.length && <p className="p-5 text-center text-sm text-stone-500">Nessuna bozza ricorrente pendente.</p>}
        </div>
      </section>
    </section>
  )
}
