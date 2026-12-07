import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import {
  fetchAccountingAuditLog,
  fetchAccountingClosureRecords,
  fetchAccountingLockConfig,
  saveAccountingClosureRecord,
  saveAccountingLockConfig,
  saveTransaction,
  type AccountingClosureRecord,
} from '../../api/ledgerApi'
import type { LedgerTransaction } from '../../domain/accounting'
import {
  analyzeJournalEntries,
  assertPeriodUnlocked,
  type AuditLogEntry,
  type JournalAnomalyFlag,
  type PeriodLockConfig,
} from '../../domain/accountingControls'
import { generateBalanceSheetReopening, generateYearEndClosingPlan } from '../../domain/yearEndClosing'
import { useGasSessionStore } from '../../stores/gasSessionStore'
import { createAccountingId, formatDateItalian, formatEuro, inputClass, parseItalianAmount } from './accountingUi'

interface StoredClosureRecord extends AccountingClosureRecord {
  registrazioni?: LedgerTransaction[]
  chiusuraPatrimoniale?: LedgerTransaction | null
  riapertura?: LedgerTransaction
}

interface ClosingControlsPanelProps {
  year: number
  token: string | null
  spreadsheetId: string | null
  entity: 'private' | 'business'
  entityName: string
  transactions: LedgerTransaction[]
  accountNatures: Record<string, 'cost' | 'revenue' | 'asset' | 'liability' | 'equity'>
  chartLoading: boolean
  onLedgerChanged: () => void
}

type ControlsTab = 'closing' | 'locks' | 'audit'

export function ClosingControlsPanel({
  year,
  token,
  spreadsheetId,
  entity,
  entityName,
  transactions,
  accountNatures,
  chartLoading,
  onLedgerChanged,
}: ClosingControlsPanelProps) {
  const clearToken = useGasSessionStore((state) => state.clearToken)
  const [tab, setTab] = useState<ControlsTab>('closing')
  const [lockConfig, setLockConfig] = useState<PeriodLockConfig | null>(null)
  const [closures, setClosures] = useState<StoredClosureRecord[]>([])
  const [auditLog, setAuditLog] = useState<Array<AuditLogEntry & { id: string }>>([])
  const [loadedScope, setLoadedScope] = useState('')
  const [lockedDate, setLockedDate] = useState('')
  const [lockedPeriodsInput, setLockedPeriodsInput] = useState('')
  const [lockedYearsInput, setLockedYearsInput] = useState('')
  const [unlockReason, setUnlockReason] = useState('')
  const [holidayInput, setHolidayInput] = useState('')
  const [thresholdInput, setThresholdInput] = useState('10.000,00')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const scope = `${token || ''}:${spreadsheetId || ''}`
  const loading = Boolean(token && spreadsheetId && loadedScope !== scope)
  const controlsReady = Boolean(token && spreadsheetId && !loading && loadedScope === scope && lockConfig)

  useEffect(() => {
    if (!token || !spreadsheetId) return
    let active = true
    void Promise.all([
      fetchAccountingLockConfig(token, spreadsheetId),
      fetchAccountingClosureRecords<StoredClosureRecord>(token, spreadsheetId),
      fetchAccountingAuditLog(token, spreadsheetId),
    ])
      .then(([config, loadedClosures, loadedLog]) => {
        if (!active) return
        setLockConfig(config)
        setLockedDate(config.lockedUntilDate || '')
        setLockedPeriodsInput((config.lockedPeriods || []).join(', '))
        setLockedYearsInput((config.lockedYears || []).join(', '))
        setClosures(loadedClosures)
        setAuditLog(loadedLog)
      })
      .catch((loadError: unknown) => {
        if (!active) return
        setLockConfig(null)
        const text = loadError instanceof Error ? loadError.message : 'Impossibile caricare blocchi e audit.'
        setError(text)
        if (text.includes('SESSION_EXPIRED')) clearToken()
      })
      .finally(() => { if (active) setLoadedScope(scope) })
    return () => { active = false }
  }, [clearToken, scope, spreadsheetId, token])

  const closingPlan = useMemo(() => {
    try {
      return {
        plan: generateYearEndClosingPlan(transactions, year, {
          accountNatures,
          resultAccount: "Risultato d'esercizio",
        }),
        error: '',
      }
    } catch (planError) {
      return {
        plan: null,
        error: planError instanceof Error ? planError.message : 'Piano di chiusura non valido.',
      }
    }
  }, [accountNatures, transactions, year])
  const existingClosure = closures.find((record) => record.esercizio === year)
  const holidays = useMemo(
    () => holidayInput.split(/[\s,;]+/).map((value) => value.trim()).filter(Boolean),
    [holidayInput],
  )
  const anomalyResults = useMemo(() => {
    try {
      const creationTimes = new Map<string, string>()
      auditLog.forEach((entry) => {
        if (entry.azione === 'create' && entry.timestamp) creationTimes.set(entry.targetId, entry.timestamp)
      })
      const entriesForAnalysis = transactions.map((transaction) => ({
        ...transaction,
        manuale: !transaction.relatedDocumentType,
        ...(creationTimes.has(transaction.id) ? { createdAt: creationTimes.get(transaction.id) } : {}),
      }))
      const threshold = parseItalianAmount(thresholdInput)
      return {
        results: analyzeJournalEntries(entriesForAnalysis, {
          holidays,
          accountNatures,
          ...(threshold !== null ? { roundAmountThreshold: threshold } : {}),
        }),
        error: '',
      }
    } catch (analysisError) {
      return {
        results: [],
        error: analysisError instanceof Error ? analysisError.message : 'Analisi scritture non riuscita.',
      }
    }
  }, [accountNatures, auditLog, holidays, thresholdInput, transactions])
  const anomalies = useMemo(() => {
    const byId = new Map(transactions.map((transaction) => [transaction.id, transaction]))
    return anomalyResults.results.flatMap((analysis) => analysis.anomalyFlags.length
      ? [{ transaction: byId.get(analysis.transactionId), flags: analysis.anomalyFlags }]
      : [])
  }, [anomalyResults.results, transactions])
  const anomalyCount = anomalies.reduce((count, item) => count + item.flags.length, 0)

  async function saveLocks(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token || !spreadsheetId || !controlsReady) return
    const periods = splitUnique(lockedPeriodsInput)
    const years = splitUnique(lockedYearsInput).map(Number)
    if (periods.some((period) => !/^\d{4}-(0[1-9]|1[0-2])$/.test(period))) {
      setError('I periodi devono avere il formato AAAA-MM.')
      return
    }
    if (years.some((item) => !Number.isInteger(item) || item < 1000 || item > 9999)) {
      setError('Gli esercizi bloccati devono essere anni validi.')
      return
    }
    const config: PeriodLockConfig = {
      lockedUntilDate: lockedDate,
      lockedPeriods: periods,
      lockedYears: years,
    }
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const saved = await saveAccountingLockConfig(token, config, spreadsheetId)
      setLockConfig(saved)
      setMessage('Lock Date aggiornato. La modifica è stata registrata nell’Audit Log.')
      await reloadAuditLog()
    } catch (saveError) {
      const text = saveError instanceof Error ? saveError.message : 'Salvataggio Lock Date non riuscito.'
      if (text.includes('SESSION_EXPIRED')) clearToken()
      setError(text)
    } finally {
      setSaving(false)
    }
  }

  async function closeYear() {
    if (!token || !spreadsheetId || !controlsReady || !lockConfig || !closingPlan.plan) return
    const plan = closingPlan.plan
    if (!plan.chiusuraEconomici && !plan.chiusuraPatrimoniali) {
      setError('Non ci sono saldi da chiudere per l’esercizio selezionato.')
      return
    }
    if (existingClosure?.stato === 'chiusa') {
      setError('L’esercizio risulta già chiuso. Usa la riapertura guidata prima di una nuova chiusura.')
      return
    }
    if (!window.confirm(`Confermi la chiusura dell’esercizio ${year}? Le scritture saranno inviate alla Prima Nota.`)) return

    setSaving(true)
    setError('')
    setMessage('')
    try {
      const id = existingClosure?.id || createAccountingId()
      const prepared = existingClosure?.stato === 'bozza' && Array.isArray(existingClosure.registrazioni)
        ? existingClosure.registrazioni
        : [plan.chiusuraEconomici, plan.chiusuraPatrimoniali]
          .filter((entry): entry is LedgerTransaction => Boolean(entry))
          .map((entry) => ({ ...entry, id: createAccountingId() }))
      const patrimonialClosing = prepared.find((entry) => (
        entry.movimenti.some((movement) => movement.descrizione.startsWith('Chiusura patrimoniale'))
      )) || null
      const draftRecord: StoredClosureRecord = {
        id,
        esercizio: year,
        stato: 'bozza',
        registrazioni: prepared,
        chiusuraPatrimoniale: patrimonialClosing,
        entita: entityName,
      }
      await saveAccountingClosureRecord(token, draftRecord, spreadsheetId)
      const unlock = unlockReason.trim() ? { motivazione: unlockReason.trim() } : undefined
      for (const transaction of prepared) {
        assertPeriodUnlocked(transaction.data, lockConfig, unlock
          ? { ruolo: 'amministratore', motivazione: unlock.motivazione }
          : undefined)
        await saveTransaction(token, transaction, entity, spreadsheetId, unlock)
      }
      const closed = await saveAccountingClosureRecord(token, {
        ...draftRecord,
        stato: 'chiusa',
        chiusaIl: new Date().toISOString(),
      }, spreadsheetId)
      setClosures((current) => [...current.filter((record) => record.esercizio !== year), closed])
      const nextConfig = {
        ...lockConfig,
        lockedYears: [...new Set([...(lockConfig.lockedYears || []), year])].sort((left, right) => left - right),
      }
      const savedConfig = await saveAccountingLockConfig(token, nextConfig, spreadsheetId)
      setLockConfig(savedConfig)
      setLockedYearsInput((savedConfig.lockedYears || []).join(', '))
      await reloadAuditLog()
      onLedgerChanged()
      setMessage(`Esercizio ${year} chiuso e bloccato. Le scritture sono state registrate in Prima Nota.`)
    } catch (closeError) {
      const text = closeError instanceof Error ? closeError.message : 'Chiusura esercizio non riuscita.'
      if (text.includes('SESSION_EXPIRED')) clearToken()
      setError(text)
      await reloadClosureRecords()
      await reloadAuditLog()
    } finally {
      setSaving(false)
    }
  }

  async function reopenYear() {
    if (!token || !spreadsheetId || !controlsReady || !lockConfig || !existingClosure) return
    if (existingClosure.stato !== 'chiusa') {
      setError('Puoi riaprire solo un esercizio in stato chiuso.')
      return
    }
    const closing = existingClosure.chiusuraPatrimoniale
    if (!isLedgerTransaction(closing)) {
      setError('Non è disponibile la scrittura patrimoniale originale per generare la riapertura.')
      return
    }
    if (!window.confirm(`Confermi la riapertura dell’esercizio ${year}?`)) return
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const reopening = {
        ...generateBalanceSheetReopening(closing, year),
        id: createAccountingId(),
      }
      const unlock = unlockReason.trim() ? { motivazione: unlockReason.trim() } : undefined
      assertPeriodUnlocked(reopening.data, lockConfig, unlock
        ? { ruolo: 'amministratore', motivazione: unlock.motivazione }
        : undefined)
      await saveTransaction(token, reopening, entity, spreadsheetId, unlock)
      const reopened = await saveAccountingClosureRecord(token, {
        ...existingClosure,
        stato: 'riaperta',
        riapertura: reopening,
        riapertaIl: new Date().toISOString(),
      }, spreadsheetId)
      setClosures((current) => current.map((record) => record.esercizio === year ? reopened : record))
      const nextConfig = {
        ...lockConfig,
        lockedYears: (lockConfig.lockedYears || []).filter((lockedYear) => lockedYear !== year),
      }
      const savedConfig = await saveAccountingLockConfig(token, nextConfig, spreadsheetId)
      setLockConfig(savedConfig)
      setLockedYearsInput((savedConfig.lockedYears || []).join(', '))
      await reloadAuditLog()
      onLedgerChanged()
      setMessage(`Riapertura al 01/01/${year + 1} registrata. Il Lock Date progressivo, se presente, resta invariato.`)
    } catch (reopenError) {
      const text = reopenError instanceof Error ? reopenError.message : 'Riapertura esercizio non riuscita.'
      if (text.includes('SESSION_EXPIRED')) clearToken()
      setError(text)
      await reloadClosureRecords()
      await reloadAuditLog()
    } finally {
      setSaving(false)
    }
  }

  async function reloadAuditLog() {
    if (!token || !spreadsheetId) return
    const log = await fetchAccountingAuditLog(token, spreadsheetId)
    setAuditLog(log)
  }

  async function reloadClosureRecords() {
    if (!token || !spreadsheetId) return
    const records = await fetchAccountingClosureRecords<StoredClosureRecord>(token, spreadsheetId)
    setClosures(records)
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap border-b border-stone-300" role="tablist" aria-label="Controlli e chiusure">
        {([
          ['closing', 'Chiusura e riapertura'],
          ['locks', 'Lock Date'],
          ['audit', 'Journal testing e audit'],
        ] as Array<[ControlsTab, string]>).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`min-h-10 border-b-2 px-4 text-sm ${tab === id ? 'border-emerald-800 font-semibold text-emerald-900' : 'border-transparent text-stone-600'}`} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {error && <p className="border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">{error}</p>}
      {message && <p className="text-sm text-emerald-800" role="status">{message}</p>}
      {loading && <p className="text-sm text-stone-500">Caricamento configurazione e log…</p>}
      {tab === 'closing' && (
        <section className="space-y-5">
          <div className="border border-stone-200 bg-white p-5">
            <p className="text-xs font-semibold uppercase text-emerald-800">Procedura guidata · {entityName || 'Entità attiva'}</p>
            <h2 className="mt-1 text-lg font-semibold">Chiusura dell’esercizio {year}</h2>
            <p className="mt-2 text-sm text-stone-600">Il piano genera chiusura dei conti economici, chiusura patrimoniale e riapertura al 01/01 successivo; ogni scrittura viene verificata in quadratura prima dell’invio.</p>
            {chartLoading && <p className="mt-3 text-sm text-stone-500">Caricamento classificazione del Piano dei Conti…</p>}
            {closingPlan.error && <p className="mt-3 text-sm text-rose-700" role="alert">{closingPlan.error}</p>}
            {closingPlan.plan && <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <ClosingStep title="Conti economici" totals={closingPlan.plan.quadratura.chiusuraEconomici} exists={Boolean(closingPlan.plan.chiusuraEconomici)} />
              <ClosingStep title="Conti patrimoniali" totals={closingPlan.plan.quadratura.chiusuraPatrimoniali} exists={Boolean(closingPlan.plan.chiusuraPatrimoniali)} />
              <ClosingStep title={`Riapertura ${year + 1}`} totals={closingPlan.plan.quadratura.riaperturaPatrimoniali} exists={Boolean(closingPlan.plan.riaperturaPatrimoniali)} />
            </div>}
            {existingClosure && <p className="mt-4 border border-stone-200 bg-stone-50 px-3 py-2 text-sm">Stato salvato: <strong>{existingClosure.stato}</strong>{existingClosure.chiusaIl ? ` · ${formatDateItalian(String(existingClosure.chiusaIl).slice(0, 10))}` : ''}</p>}
            <label className="mt-4 block max-w-xl text-xs text-stone-600">Motivazione per eventuale sblocco amministrativo
              <input className={`${inputClass} mt-1`} value={unlockReason} onChange={(event) => setUnlockReason(event.target.value)} maxLength={300} placeholder="Richiesta dal server solo se il periodo è bloccato" />
            </label>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className="min-h-10 bg-emerald-800 px-4 text-sm font-medium text-white disabled:opacity-50" onClick={() => void closeYear()} disabled={!controlsReady || saving || chartLoading || Boolean(closingPlan.error) || existingClosure?.stato === 'chiusa'}>{saving ? 'Operazione…' : `Conferma chiusura ${year}`}</button>
              <button type="button" className="min-h-10 border border-emerald-800 px-4 text-sm font-medium text-emerald-900 disabled:opacity-50" onClick={() => void reopenYear()} disabled={!controlsReady || saving || existingClosure?.stato !== 'chiusa'}>Riapri esercizio</button>
            </div>
            <p className="mt-3 text-xs text-stone-500">La chiusura richiede un account amministratore sul backend. Al termine viene aggiunto l’anno ai periodi bloccati. Se un invio si interrompe, la bozza persistente permette di riprendere senza duplicare le scritture già accettate da GAS.</p>
          </div>
        </section>
      )}
      {tab === 'locks' && (
        <form onSubmit={(event) => void saveLocks(event)} className="grid gap-4 border border-stone-200 bg-white p-5">
          <div><h2 className="text-lg font-semibold">Blocchi dei periodi contabili</h2><p className="mt-1 text-sm text-stone-600">Il server impedisce inserimento, modifica, cancellazione e registrazione di pagamenti nei periodi bloccati.</p></div>
          <Field label="Bloccato fino al (incluso)"><input className={inputClass} type="date" value={lockedDate} onChange={(event) => setLockedDate(event.target.value)} /></Field>
          <Field label="Mesi bloccati (AAAA-MM, separati da virgola)"><input className={inputClass} value={lockedPeriodsInput} onChange={(event) => setLockedPeriodsInput(event.target.value)} placeholder="2026-03, 2026-06" /></Field>
          <Field label="Esercizi bloccati (separati da virgola)"><input className={inputClass} value={lockedYearsInput} onChange={(event) => setLockedYearsInput(event.target.value)} placeholder="2024, 2025" /></Field>
          <p className="text-xs text-stone-500">Il salvataggio e lo sblocco sono verificati dal server e richiedono l’amministratore contabile. Le operazioni autorizzate con motivazione sono tracciate nell’Audit Log.</p>
          <div><button type="submit" className="min-h-10 bg-emerald-800 px-4 text-sm font-medium text-white disabled:opacity-50" disabled={!controlsReady || saving}>{saving ? 'Salvataggio…' : 'Salva Lock Date'}</button></div>
          <div className="border-t border-stone-200 pt-3 text-xs text-stone-600">
            <p>Data limite: <strong>{lockConfig?.lockedUntilDate ? formatDateItalian(lockConfig.lockedUntilDate) : 'nessuna'}</strong></p>
            <p className="mt-1">Mesi: <strong>{(lockConfig?.lockedPeriods || []).join(', ') || 'nessuno'}</strong></p>
            <p className="mt-1">Esercizi: <strong>{(lockConfig?.lockedYears || []).join(', ') || 'nessuno'}</strong></p>
          </div>
        </form>
      )}
      {tab === 'audit' && (
        <section className="space-y-5">
          <div className="border border-stone-200 bg-white p-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div><h2 className="text-lg font-semibold">Journal Entry Testing</h2><p className="mt-1 text-sm text-stone-600">Analisi di quadratura, date anomale, importi tondi e classificazione atipica.</p></div>
              <span className="border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{anomalyCount} anomalie · {anomalies.length} scritture</span>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Field label="Festività da controllare (AAAA-MM-GG, separate da virgola)"><input className={inputClass} value={holidayInput} onChange={(event) => setHolidayInput(event.target.value)} placeholder="2026-01-01, 2026-04-06" /></Field>
              <Field label="Soglia importi tondi (€)"><input className={inputClass} inputMode="decimal" value={thresholdInput} onChange={(event) => setThresholdInput(event.target.value)} /></Field>
            </div>
            <p className="mt-2 text-xs text-stone-500">Le scritture senza collegamento a documento sono trattate come manuali; il timestamp, quando disponibile, deriva dall’Audit Log.</p>
            {anomalyResults.error && <p className="mt-3 text-sm text-rose-700" role="alert">{anomalyResults.error}</p>}
            {!anomalies.length && !anomalyResults.error && <p className="mt-4 border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">Nessuna anomalia rilevata nei movimenti caricati.</p>}
            {!!anomalies.length && <div className="mt-4 max-h-96 overflow-auto border border-stone-200"><table className="w-full min-w-[700px] text-left text-sm"><thead className="sticky top-0 bg-stone-100 text-xs uppercase text-stone-600"><tr><th className="px-3 py-2">Data</th><th className="px-3 py-2">Scrittura</th><th className="px-3 py-2">Anomalia</th><th className="px-3 py-2">Gravità</th></tr></thead><tbody className="divide-y divide-stone-100">{anomalies.flatMap(({ transaction, flags }) => flags.map((flag, index) => <AnomalyRow key={`${transaction?.id || 'entry'}-${flag.tipo}-${index}`} transaction={transaction} flag={flag} />))}</tbody></table></div>}
          </div>
          <div className="border border-stone-200 bg-white p-5">
            <div className="flex items-center justify-between gap-3"><div><h2 className="text-lg font-semibold">Audit Log</h2><p className="mt-1 text-sm text-stone-600">Eventi recenti di creazione, modifica, cancellazione, chiusura, riapertura e riconciliazione.</p></div><button type="button" className="text-sm font-medium text-emerald-900 underline" disabled={!token || !spreadsheetId} onClick={() => void reloadAuditLog().catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : 'Aggiornamento audit non riuscito.'))}>Aggiorna</button></div>
            {!auditLog.length ? <p className="mt-4 text-sm text-stone-500">Nessun evento registrato.</p> : <ol className="mt-4 divide-y divide-stone-100">{[...auditLog].reverse().slice(0, 100).map((entry) => <li key={entry.id} className="grid gap-1 py-3 sm:grid-cols-[150px_100px_1fr]"><time className="text-xs text-stone-500">{formatDateItalian(entry.timestamp.slice(0, 10))} {entry.timestamp.slice(11, 16)}</time><span className="text-xs font-semibold uppercase text-emerald-900">{entry.azione}</span><span className="text-sm text-stone-700">{entry.sintesiModifiche}<span className="ml-2 text-xs text-stone-400">· {entry.userId || 'utente'} · {entry.targetId.slice(0, 8)}</span></span></li>)}</ol>}
          </div>
        </section>
      )}
    </div>
  )
}

function ClosingStep({ title, totals, exists }: {
  title: string
  totals: { dare: number; avere: number; differenza: number }
  exists: boolean
}) {
  return <article className="border border-stone-200 bg-stone-50 p-3"><h3 className="text-sm font-semibold">{title}</h3><p className="mt-2 text-xs text-stone-600">{exists ? 'Scrittura prevista' : 'Nessuna scrittura necessaria'}</p><p className="mt-2 text-xs">Dare {formatEuro.format(totals.dare)} · Avere {formatEuro.format(totals.avere)}</p><p className={`mt-1 text-xs font-semibold ${totals.differenza === 0 ? 'text-emerald-800' : 'text-rose-700'}`}>{totals.differenza === 0 ? 'Quadrata' : `Differenza ${formatEuro.format(totals.differenza)}`}</p></article>
}

function AnomalyRow({ transaction, flag }: { transaction?: LedgerTransaction; flag: JournalAnomalyFlag }) {
  return <tr><td className="px-3 py-2">{formatDateItalian(transaction?.data || '')}</td><td className="px-3 py-2">{transaction?.id.slice(0, 8) || '—'}</td><td className="px-3 py-2">{flag.descrizione}</td><td className="px-3 py-2 capitalize">{flag.gravita}</td></tr>
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block text-xs text-stone-600">{label}<div className="mt-1">{children}</div></label>
}

function splitUnique(value: string): string[] {
  return [...new Set(value.split(/[\s,;]+/).map((item) => item.trim()).filter(Boolean))]
}

function isLedgerTransaction(value: unknown): value is LedgerTransaction {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<LedgerTransaction>
  return typeof candidate.id === 'string'
    && typeof candidate.data === 'string'
    && Array.isArray(candidate.movimenti)
    && candidate.movimenti.length > 0
}
