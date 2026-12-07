import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react'
import {
  fetchAccountingLockConfig,
  fetchAccountingModuleRecords,
  fetchAllExpenses,
  fetchAllInvoices,
  registerDocumentPayment,
  saveAccountingModuleRecord,
  saveTransaction,
  type AccountingModuleRecord,
} from '../../api/ledgerApi'
import type { LedgerTransaction } from '../../domain/accounting'
import { assertPeriodUnlocked, type PeriodLockConfig } from '../../domain/accountingControls'
import {
  buildReceivablesSchedule,
  buildPayablesSchedule,
  calculateAgingTotals,
  type OpenDueItem,
} from '../../domain/dueSchedule'
import {
  createMissingLedgerDrafts,
  matchBankStatement,
  parseBankCsv,
  parseBankOfx,
  type BankStatementLine,
  type ReconciliationResult,
} from '../../domain/bankReconciliation'
import { type IssuedExpense } from '../../domain/expenses'
import { type InvoicePayment, type IssuedInvoice } from '../../domain/invoicing'
import { queueTransaction } from '../../offline/offlineLedger'
import { useGasSessionStore } from '../../stores/gasSessionStore'
import { formatDateItalian, formatEuro, inputClass, parseItalianAmount, createAccountingId } from './accountingUi'

interface BankAndDuePanelProps {
  year: number
  token: string | null
  spreadsheetId: string | null
  entity: 'private' | 'business'
  accounts: string[]
  managements: string[]
  transactions: LedgerTransaction[]
  onLedgerChanged: () => void
}

interface DueScheduleRecord extends OpenDueItem {
  tipoDocumento: 'invoice' | 'expense'
}

export function BankAndDuePanel({
  year,
  token,
  spreadsheetId,
  entity,
  accounts,
  managements,
  transactions,
  onLedgerChanged,
}: BankAndDuePanelProps) {
  const clearToken = useGasSessionStore((state) => state.clearToken)
  const [lines, setLines] = useState<BankStatementLine[]>([])
  const [fileName, setFileName] = useState('')
  const [parseError, setParseError] = useState('')
  const [operationError, setOperationError] = useState('')
  const [message, setMessage] = useState('')
  const [toleranceDays, setToleranceDays] = useState('3')
  const [toleranceAmount, setToleranceAmount] = useState('0,02')
  const [bankAccount, setBankAccount] = useState('')
  const [costAccount, setCostAccount] = useState('Costi bancari')
  const [revenueAccount, setRevenueAccount] = useState('Ricavi diversi')
  const [commissionAccount, setCommissionAccount] = useState('Commissioni bancarie')
  const [unlockReason, setUnlockReason] = useState('')
  const [generatedLineIds, setGeneratedLineIds] = useState<string[]>([])
  const [reconciliations, setReconciliations] = useState<AccountingModuleRecord[]>([])
  const [invoices, setInvoices] = useState<IssuedInvoice[]>([])
  const [expenses, setExpenses] = useState<IssuedExpense[]>([])
  const [lockConfig, setLockConfig] = useState<PeriodLockConfig | null>(null)
  const [asOfDate, setAsOfDate] = useState(() => localIsoDate())
  const [dueFilter, setDueFilter] = useState<'tutte' | 'attiva' | 'passiva'>('tutte')
  const [selectedDueId, setSelectedDueId] = useState('')
  const [paymentDate, setPaymentDate] = useState(() => localIsoDate())
  const [paymentAmount, setPaymentAmount] = useState('')
  const [paymentAccount, setPaymentAccount] = useState('')
  const [savingPayment, setSavingPayment] = useState(false)
  const [creatingEntries, setCreatingEntries] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [loadedScope, setLoadedScope] = useState('')
  const scope = `${token || ''}:${spreadsheetId || ''}`
  const loading = refreshing || Boolean(token && spreadsheetId && loadedScope !== scope)
  const ready = Boolean(token && spreadsheetId && !loading && loadedScope === scope && lockConfig)

  const bankAccounts = useMemo(
    () => accounts.filter((account) => /banca|bank|cassa|conto corrente|liquidit|postepay|paypal/i.test(account)),
    [accounts],
  )
  const selectedBankAccount = bankAccount || bankAccounts[0] || ''
  const selectedPaymentAccount = paymentAccount || bankAccounts[0] || ''

  useEffect(() => {
    if (!token || !spreadsheetId) return
    let active = true
    void Promise.all([
      fetchAllInvoices(token, spreadsheetId),
      fetchAllExpenses(token, spreadsheetId),
      fetchAccountingModuleRecords(token, 'Riconciliazioni_Bancarie', spreadsheetId),
      fetchAccountingLockConfig(token, spreadsheetId),
    ])
      .then(([loadedInvoices, loadedExpenses, loadedReconciliations, loadedLock]) => {
        if (!active) return
        setInvoices(loadedInvoices)
        setExpenses(loadedExpenses)
        setReconciliations(loadedReconciliations)
        setLockConfig(loadedLock)
      })
      .catch((error: unknown) => {
        if (!active) return
        setLockConfig(null)
        const text = error instanceof Error ? error.message : 'Impossibile caricare riconciliazioni e scadenzario.'
        setOperationError(text)
        if (text.includes('SESSION_EXPIRED')) clearToken()
      })
      .finally(() => { if (active) setLoadedScope(scope) })
    return () => { active = false }
  }, [clearToken, scope, spreadsheetId, token])

  const results = useMemo(() => matchBankStatement(lines, transactions, {
    tolleranzaGiorni: Number(toleranceDays) || 0,
    tolleranzaImporto: parseItalianAmount(toleranceAmount) ?? 0,
    ...(selectedBankAccount ? { contoBancario: selectedBankAccount } : {}),
  }), [lines, selectedBankAccount, toleranceAmount, toleranceDays, transactions])

  const dueItems = useMemo<DueScheduleRecord[]>(() => [
    ...buildReceivablesSchedule(invoices, asOfDate).map((item) => ({ ...item, tipoDocumento: 'invoice' as const })),
    ...buildPayablesSchedule(expenses, asOfDate).map((item) => ({ ...item, tipoDocumento: 'expense' as const })),
  ].filter((item) => dueFilter === 'tutte' || item.direzione === dueFilter)
    .sort((left, right) => left.dataScadenza.localeCompare(right.dataScadenza)), [asOfDate, dueFilter, expenses, invoices])
  const aging = useMemo(() => ({
    attiva: calculateAgingTotals(dueItems.filter((item) => item.direzione === 'attiva')),
    passiva: calculateAgingTotals(dueItems.filter((item) => item.direzione === 'passiva')),
  }), [dueItems])
  const selectedDue = dueItems.find((item) => item.id === selectedDueId)

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    setParseError('')
    setOperationError('')
    setMessage('')
    setGeneratedLineIds([])
    try {
      const source = await file.text()
      const parsed = /\.(ofx|qfx)$/i.test(file.name) ? parseBankOfx(source) : parseBankCsv(source)
      setLines(parsed)
      setFileName(file.name)
      if (!parsed.length) setParseError('Il file non contiene movimenti bancari validi.')
    } catch (error) {
      setLines([])
      setFileName(file.name)
      setParseError(error instanceof Error ? error.message : 'Impossibile leggere l’estratto conto.')
    } finally {
      input.value = ''
    }
  }

  async function persistReconciliation() {
    if (!token || !spreadsheetId || !lines.length) return
    setOperationError('')
    setMessage('')
    try {
      const saved = await saveAccountingModuleRecord(token, 'Riconciliazioni_Bancarie', {
        id: createAccountingId(),
        stato: 'analizzata',
        esercizio: year,
        nomeFile: fileName,
        dataImportazione: new Date().toISOString(),
        numeroRighe: lines.length,
        totaliStato: counts,
      }, spreadsheetId)
      setReconciliations((current) => [saved, ...current])
      setMessage('Riconciliazione salvata e registrata nell’Audit Log.')
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Salvataggio riconciliazione non riuscito.'
      if (text.includes('SESSION_EXPIRED')) clearToken()
      setOperationError(text)
    }
  }

  async function createMissingEntries() {
    if (!token || !spreadsheetId || !ready || !lockConfig) {
      setOperationError('Accedi a GAS e seleziona un’entità per registrare le scritture mancanti.')
      return
    }
    setOperationError('')
    setMessage('')
    setCreatingEntries(true)
    let queued = false
    const administrativeUnlock = unlockReason.trim()
      ? { motivazione: unlockReason.trim() }
      : undefined
    try {
      const missingResults = results.filter((result): result is ReconciliationResult & { rigaEstratto: BankStatementLine } => (
        result.stato === 'unmatched_statement'
        && result.rigaEstratto !== undefined
        && result.rigaEstratto.importo !== 0
        && !generatedLineIds.includes(result.rigaEstratto.id)
      ))
      const drafts = createMissingLedgerDrafts(missingResults, {
        banca: selectedBankAccount,
        costoAddebiti: costAccount,
        ricavoAccrediti: revenueAccount,
        commissioni: commissionAccount,
      }, managements[0] || '')
      if (!drafts.length) {
        setMessage('Non ci sono righe mancanti da registrare.')
        return
      }
      for (let index = 0; index < drafts.length; index += 1) {
        const draft = { ...drafts[index], id: createAccountingId() }
        assertPeriodUnlocked(draft.data, lockConfig, administrativeUnlock
          ? { ruolo: 'amministratore', motivazione: administrativeUnlock.motivazione }
          : undefined)
        if (administrativeUnlock) {
          await saveTransaction(token, draft, entity, spreadsheetId, administrativeUnlock)
        } else {
          await queueTransaction(draft, entity, spreadsheetId)
          queued = true
        }
        const lineId = missingResults[index].rigaEstratto.id
        setGeneratedLineIds((current) => [...new Set([...current, lineId])])
      }
      onLedgerChanged()
      setMessage(`${drafts.length} ${drafts.length === 1 ? (administrativeUnlock ? 'scrittura registrata' : 'scrittura accodata') : (administrativeUnlock ? 'scritture registrate' : 'scritture accodate')} in Prima Nota.`)
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Generazione scritture non riuscita.'
      if (text.includes('SESSION_EXPIRED')) clearToken()
      setOperationError(text)
    } finally {
      if (queued) window.dispatchEvent(new Event('accounting:sync-request'))
      setCreatingEntries(false)
    }
  }

  async function handlePayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token || !spreadsheetId || !selectedDue) return
    if (!lockConfig || !ready) {
      setOperationError('Attendi il caricamento del Lock Date prima di registrare il pagamento.')
      return
    }
    const amount = parseItalianAmount(paymentAmount)
    if (!amount || amount <= 0 || amount > selectedDue.residuoAperto + 0.005) {
      setOperationError('Inserisci un importo positivo non superiore al residuo aperto.')
      return
    }
    if (!selectedPaymentAccount) {
      setOperationError('Seleziona il conto banca o cassa del pagamento.')
      return
    }
    const unlock = unlockReason.trim() ? { motivazione: unlockReason.trim() } : undefined
    try {
      assertPeriodUnlocked(paymentDate, lockConfig, unlock
        ? { ruolo: 'amministratore', motivazione: unlock.motivazione }
        : undefined)
    } catch (error) {
      setOperationError(error instanceof Error ? error.message : 'Il periodo contabile è bloccato.')
      return
    }
    const payment: InvoicePayment = {
      data: paymentDate,
      importo: Math.round(amount * 100) / 100,
      conto: selectedPaymentAccount,
      linkedTransactionId: createAccountingId(),
    }
    setSavingPayment(true)
    setOperationError('')
    setMessage('')
    try {
      await registerDocumentPayment(
        token,
        selectedDue.tipoDocumento,
        selectedDue.id,
        payment,
        spreadsheetId,
        unlock,
      )
      setPaymentAmount('')
      setSelectedDueId('')
      const [nextInvoices, nextExpenses] = await Promise.all([
        fetchAllInvoices(token, spreadsheetId),
        fetchAllExpenses(token, spreadsheetId),
      ])
      setInvoices(nextInvoices)
      setExpenses(nextExpenses)
      onLedgerChanged()
      setMessage('Pagamento registrato in Prima Nota e sul documento.')
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Registrazione del pagamento non riuscita.'
      if (text.includes('SESSION_EXPIRED')) clearToken()
      setOperationError(text)
    } finally {
      setSavingPayment(false)
    }
  }

  const counts = results.reduce<Record<string, number>>((summary, result) => {
    summary[result.stato] = (summary[result.stato] || 0) + 1
    return summary
  }, {})
  const pendingStatementCount = results.filter((result) => (
    result.stato === 'unmatched_statement'
    && result.rigaEstratto
    && result.rigaEstratto.importo !== 0
    && !generatedLineIds.includes(result.rigaEstratto.id)
  )).length

  return (
    <div className="space-y-8">
      <section className="space-y-4 border border-stone-200 bg-white p-5">
        <div>
          <h2 className="text-lg font-semibold">Riconciliazione bancaria</h2>
          <p className="mt-1 text-sm text-stone-600">Importa CSV, OFX o QFX. CSV con intestazioni riconosciute e separatore automatico `;` o `,`.</p>
        </div>
        <label className="block text-sm text-stone-700">Estratto conto
          <input className="mt-2 block w-full text-sm file:mr-3 file:min-h-10 file:border-0 file:bg-emerald-800 file:px-4 file:text-white" type="file" accept=".csv,.ofx,.qfx,text/csv,application/x-ofx" onChange={(event) => void handleFileChange(event)} />
        </label>
        {fileName && <p className="text-xs text-stone-500">File: {fileName} · {lines.length} movimenti letti</p>}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs text-stone-600">Conto banca
            <select className={`${inputClass} mt-1`} value={selectedBankAccount} onChange={(event) => setBankAccount(event.target.value)}>
              <option value="">Rilevamento automatico</option>
              {bankAccounts.map((account) => <option key={account}>{account}</option>)}
            </select>
          </label>
          <label className="text-xs text-stone-600">Tolleranza data (giorni)
            <input className={`${inputClass} mt-1`} type="number" min="0" max="30" value={toleranceDays} onChange={(event) => setToleranceDays(event.target.value)} />
          </label>
          <label className="text-xs text-stone-600">Tolleranza importo (€)
            <input className={`${inputClass} mt-1`} inputMode="decimal" value={toleranceAmount} onChange={(event) => setToleranceAmount(event.target.value)} />
          </label>
          <label className="text-xs text-stone-600">Motivazione sblocco amministrativo (se necessaria)
            <input className={`${inputClass} mt-1`} value={unlockReason} onChange={(event) => setUnlockReason(event.target.value)} maxLength={300} />
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-xs text-stone-600">Conto costi addebiti
            <select className={`${inputClass} mt-1`} value={costAccount} onChange={(event) => setCostAccount(event.target.value)}>
              {accounts.map((account) => <option key={account}>{account}</option>)}
            </select>
          </label>
          <label className="text-xs text-stone-600">Conto ricavi accrediti
            <select className={`${inputClass} mt-1`} value={revenueAccount} onChange={(event) => setRevenueAccount(event.target.value)}>
              {accounts.map((account) => <option key={account}>{account}</option>)}
            </select>
          </label>
          <label className="text-xs text-stone-600">Conto commissioni
            <select className={`${inputClass} mt-1`} value={commissionAccount} onChange={(event) => setCommissionAccount(event.target.value)}>
              {accounts.map((account) => <option key={account}>{account}</option>)}
            </select>
          </label>
        </div>
        {parseError && <p className="border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">{parseError}</p>}
        {operationError && <p className="border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">{operationError}</p>}
        {message && <p className="text-sm text-emerald-800" role="status">{message}</p>}
        {lines.length > 0 && (
          <>
            <div className="flex flex-wrap gap-2 text-xs">
              <StatusCount label="Riconciliate" count={counts.matched || 0} />
              <StatusCount label="Solo banca" count={counts.unmatched_statement || 0} />
              <StatusCount label="Solo Prima Nota" count={counts.unmatched_ledger || 0} />
              <StatusCount label="Possibili duplicati" count={counts.potential_duplicate || 0} />
            </div>
            <div className="max-h-96 overflow-auto border border-stone-200">
              <table className="w-full min-w-[780px] text-left text-sm">
                <thead className="sticky top-0 bg-stone-100 text-xs uppercase text-stone-600">
                  <tr><th className="px-3 py-2">Data</th><th className="px-3 py-2">Descrizione</th><th className="px-3 py-2 text-right">Importo</th><th className="px-3 py-2">Stato</th><th className="px-3 py-2">Prima Nota</th></tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {results.map((result, index) => <ReconciliationRow key={`${result.stato}-${result.rigaEstratto?.id || result.scrittura?.id || index}`} result={result} generated={generatedLineIds.includes(result.rigaEstratto?.id || '')} />)}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="min-h-10 border border-emerald-800 px-4 text-sm font-medium text-emerald-900 hover:bg-emerald-50 disabled:opacity-50" onClick={() => void persistReconciliation()} disabled={!token || !spreadsheetId}>Salva riconciliazione</button>
              <button type="button" className="min-h-10 bg-emerald-800 px-4 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50" onClick={() => void createMissingEntries()} disabled={!pendingStatementCount || !ready || creatingEntries}>Genera scritture mancanti</button>
            </div>
          </>
        )}
        {loading && <p className="text-xs text-stone-500">Caricamento documenti, riconciliazioni e blocchi…</p>}
        {reconciliations.length > 0 && (
          <details className="border-t border-stone-200 pt-3">
            <summary className="cursor-pointer text-sm font-medium text-stone-700">Riconciliazioni salvate ({reconciliations.length})</summary>
            <ul className="mt-2 space-y-1 text-xs text-stone-600">
              {reconciliations.slice(0, 10).map((record) => (
                <li key={record.id}>{String(record.nomeFile || 'Estratto conto')} · {String(record.stato || 'salvata')} · {String(record.numeroRighe || 0)} righe</li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className="space-y-4 border border-stone-200 bg-white p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Scadenzario attivo e passivo</h2>
            <p className="mt-1 text-sm text-stone-600">Residui da fatture emesse e spese registrate, con aging calcolato alla data scelta.</p>
          </div>
          <label className="text-xs text-stone-600">Situazione al
            <input className={`${inputClass} mt-1`} type="date" value={asOfDate} onChange={(event) => setAsOfDate(event.target.value)} />
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <AgingSummary title="Crediti attivi" totals={aging.attiva} />
          <AgingSummary title="Debiti passivi" totals={aging.passiva} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2">
            {(['tutte', 'attiva', 'passiva'] as const).map((filter) => (
              <button key={filter} type="button" aria-pressed={dueFilter === filter} className={`min-h-9 border px-3 text-xs font-medium ${dueFilter === filter ? 'border-emerald-800 bg-emerald-50 text-emerald-900' : 'border-stone-300 text-stone-600'}`} onClick={() => setDueFilter(filter)}>
                {filter === 'tutte' ? 'Tutte' : filter === 'attiva' ? 'Attive' : 'Passive'}
              </button>
            ))}
          </div>
          <button type="button" className="text-xs font-medium text-emerald-900 underline" onClick={() => { setRefreshing(true); void Promise.all([fetchAllInvoices(token || '', spreadsheetId || ''), fetchAllExpenses(token || '', spreadsheetId || '')]).then(([nextInvoices, nextExpenses]) => { setInvoices(nextInvoices); setExpenses(nextExpenses); setOperationError('') }).catch((error: unknown) => setOperationError(error instanceof Error ? error.message : 'Aggiornamento scadenzario non riuscito.')).finally(() => setRefreshing(false)) }} disabled={!token || !spreadsheetId || loading}>Aggiorna scadenzario</button>
        </div>
        {dueItems.length === 0
          ? <p className="border border-stone-200 bg-stone-50 px-4 py-6 text-center text-sm text-stone-500">Nessuna partita aperta alla data selezionata.</p>
          : <div className="overflow-x-auto border border-stone-200">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="bg-stone-100 text-xs uppercase text-stone-600">
                <tr><th className="px-3 py-2">Partita</th><th className="px-3 py-2">Scadenza</th><th className="px-3 py-2 text-right">Totale</th><th className="px-3 py-2 text-right">Pagato</th><th className="px-3 py-2 text-right">Residuo</th><th className="px-3 py-2">Aging</th><th className="px-3 py-2"><span className="sr-only">Azioni</span></th></tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {dueItems.map((item) => (
                  <tr key={`${item.tipoDocumento}-${item.id}`}>
                    <td className="px-3 py-2"><span className="font-medium">{item.descrizione}</span><span className="ml-2 text-xs text-stone-500">{item.direzione === 'attiva' ? 'Attiva' : 'Passiva'}</span></td>
                    <td className="px-3 py-2">{formatDateItalian(item.dataScadenza)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatEuro.format(item.importoTotale)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatEuro.format(item.importoPagato)}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatEuro.format(item.residuoAperto)}</td>
                    <td className="px-3 py-2">{item.fasciaAging ? `${item.fasciaAging} gg` : 'Non scaduta'}</td>
                    <td className="px-3 py-2"><button type="button" className="text-xs font-medium text-emerald-900 underline" onClick={() => { setSelectedDueId(selectedDueId === item.id ? '' : item.id); setPaymentAmount(String(item.residuoAperto).replace('.', ',')); setOperationError('') }}>Registra pagamento</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>}
        {selectedDue && (
          <form onSubmit={(event) => void handlePayment(event)} className="grid gap-3 border border-emerald-200 bg-emerald-50 p-4 sm:grid-cols-2 lg:grid-cols-5">
            <p className="text-sm font-semibold text-emerald-950 sm:col-span-2 lg:col-span-5">Pagamento rapido · {selectedDue.descrizione}</p>
            <label className="text-xs text-stone-700">Data
              <input className={`${inputClass} mt-1`} type="date" value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} required />
            </label>
            <label className="text-xs text-stone-700">Importo (€)
              <input className={`${inputClass} mt-1`} inputMode="decimal" value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} required />
            </label>
            <label className="text-xs text-stone-700">Conto banca/cassa
              <select className={`${inputClass} mt-1`} value={selectedPaymentAccount} onChange={(event) => setPaymentAccount(event.target.value)} required>
                {bankAccounts.map((account) => <option key={account}>{account}</option>)}
                {!bankAccounts.length && <option value="">Nessun conto disponibile</option>}
              </select>
            </label>
            <label className="text-xs text-stone-700">Motivazione sblocco (se necessaria)
              <input className={`${inputClass} mt-1`} value={unlockReason} onChange={(event) => setUnlockReason(event.target.value)} maxLength={300} />
            </label>
            <div className="flex items-end gap-2">
              <button type="submit" className="min-h-10 bg-emerald-800 px-3 text-sm font-medium text-white disabled:opacity-50" disabled={savingPayment}>{savingPayment ? 'Registrazione…' : 'Conferma pagamento'}</button>
              <button type="button" className="min-h-10 border border-stone-300 px-3 text-sm text-stone-700" onClick={() => setSelectedDueId('')}>Annulla</button>
            </div>
          </form>
        )}
      </section>
    </div>
  )
}

function StatusCount({ label, count }: { label: string; count: number }) {
  return <span className="border border-stone-200 bg-stone-50 px-3 py-2 text-stone-700">{label}: <strong>{count}</strong></span>
}

function ReconciliationRow({ result, generated }: { result: ReconciliationResult; generated: boolean }) {
  const statement = result.rigaEstratto
  const ledger = result.scrittura
  const statusLabels = {
    matched: 'Riconciliata',
    unmatched_statement: generated ? 'Scrittura accodata' : 'Solo banca',
    unmatched_ledger: 'Solo Prima Nota',
    potential_duplicate: 'Possibile duplicato',
  }
  return (
    <tr>
      <td className="px-3 py-2">{formatDateItalian(statement?.data || ledger?.data || '')}</td>
      <td className="px-3 py-2">{statement?.descrizione || ledger?.movimenti[0]?.descrizione || '—'}</td>
      <td className="px-3 py-2 text-right tabular-nums">{statement ? formatEuro.format(statement.importo) : ledger ? formatEuro.format(ledger.totale) : '—'}</td>
      <td className="px-3 py-2">{statusLabels[result.stato]}</td>
      <td className="px-3 py-2">{ledger ? `${ledger.data} · ${ledger.id.slice(0, 8)}` : '—'}</td>
    </tr>
  )
}

function AgingSummary({ title, totals }: { title: string; totals: ReturnType<typeof calculateAgingTotals> }) {
  return (
    <section className="border border-stone-200 bg-stone-50 p-4">
      <h3 className="text-sm font-semibold text-stone-800">{title}</h3>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
        <AgingAmount label="Non scaduto" value={totals.nonScaduto} />
        <AgingAmount label="0–30 gg" value={totals['0-30']} />
        <AgingAmount label="31–60 gg" value={totals['31-60']} />
        <AgingAmount label="61–90 gg" value={totals['61-90']} />
        <AgingAmount label="Oltre 90 gg" value={totals['>90']} />
      </dl>
    </section>
  )
}

function AgingAmount({ label, value }: { label: string; value: number }) {
  return <div><dt className="text-stone-500">{label}</dt><dd className="mt-1 font-semibold tabular-nums">{formatEuro.format(value)}</dd></div>
}

function localIsoDate(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}
