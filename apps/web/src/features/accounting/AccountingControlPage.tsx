import { useEffect, useMemo, useState } from 'react'
import { fetchChartOfAccounts, type ChartOfAccount } from '../../api/ledgerApi'
import { buildAccountingReportsForYear } from '../../domain/accounting'
import { useEntityStore } from '../../stores/entityStore'
import { useGasSessionStore } from '../../stores/gasSessionStore'
import { useLedgerStore } from '../../stores/ledgerStore'
import { AssetsAccrualsPanel } from './AssetsAccrualsPanel'
import { BankAndDuePanel } from './BankAndDuePanel'
import { ClosingControlsPanel } from './ClosingControlsPanel'
import { chartAccountNatures } from './accountingUi'

type AccountingTab = 'banche' | 'beni' | 'chiusure'

const tabs: Array<{ id: AccountingTab; label: string }> = [
  { id: 'banche', label: 'Riconciliazione e scadenzario' },
  { id: 'beni', label: 'Cespiti e competenza' },
  { id: 'chiusure', label: 'Lock, chiusure e audit' },
]
const EMPTY_CHART: ChartOfAccount[] = []

export function AccountingControlPage({ year }: { year: number }) {
  const token = useGasSessionStore((state) => state.token)
  const clearToken = useGasSessionStore((state) => state.clearToken)
  const entities = useEntityStore((state) => state.entities)
  const activeEntityId = useEntityStore((state) => state.activeEntityId)
  const spreadsheetId = useEntityStore((state) => state.activeSpreadsheetId)
  const activeEntity = entities.find((entity) => entity.id === activeEntityId)
  const isBusiness = activeEntity?.tipologia === 'Azienda'
  const transactions = useLedgerStore((state) => state.transactions)
  const historyTransactions = useLedgerStore((state) => state.historyTransactions)
  const refresh = useLedgerStore((state) => state.refresh)
  const [tab, setTab] = useState<AccountingTab>('banche')
  const [chartResult, setChartResult] = useState<{
    spreadsheetId: string
    accounts: ChartOfAccount[]
    error?: string
  } | null>(null)

  useEffect(() => {
    if (!token || !spreadsheetId || !isBusiness) return

    let active = true
    void fetchChartOfAccounts(token, spreadsheetId)
      .then((accounts) => {
        if (active) setChartResult({ spreadsheetId, accounts: accounts.filter((account) => account.attivo) })
      })
      .catch((error: unknown) => {
        if (!active) return
        const message = error instanceof Error ? error.message : 'Impossibile caricare il Piano dei Conti.'
        setChartResult({ spreadsheetId, accounts: [], error: message })
        if (message.includes('SESSION_EXPIRED')) clearToken()
      })
    return () => { active = false }
  }, [clearToken, isBusiness, spreadsheetId, token])

  const matchingChart = chartResult?.spreadsheetId === spreadsheetId && isBusiness ? chartResult : null
  const chart = matchingChart?.accounts || EMPTY_CHART
  const chartError = matchingChart?.error || ''
  const loadingChart = Boolean(token && spreadsheetId && isBusiness && !matchingChart)
  const allTransactions = useMemo(
    () => [...historyTransactions, ...transactions],
    [historyTransactions, transactions],
  )
  const reports = useMemo(
    () => buildAccountingReportsForYear(allTransactions, year),
    [allTransactions, year],
  )
  const accountNatures = useMemo(() => {
    const result = chartAccountNatures(chart)
    reports.contoEconomico.righe.forEach((row) => {
      result[row.conto] ||= row.ricavi > 0 ? 'revenue' : 'cost'
    })
    reports.statoPatrimoniale.attivita.forEach((row) => { result[row.conto] ||= 'asset' })
    reports.statoPatrimoniale.passivita.forEach((row) => {
      result[row.conto] ||= /capitale|patrimonio|riserva|utile|perdita/i.test(row.conto) ? 'equity' : 'liability'
    })
    return result
  }, [chart, reports])
  const accounts = useMemo(() => [...new Set([
    ...chart.map((account) => account.descrizione),
    ...reports.conti,
    'Banca c/c',
    'Commissioni bancarie',
    'Interessi attivi',
    'Interessi passivi',
    'Costi bancari',
    'Ricavi diversi',
  ])].filter(Boolean).sort((left, right) => left.localeCompare(right, 'it')), [chart, reports.conti])
  const managements = reports.gestioni

  function refreshLedger() {
    if (spreadsheetId) void refresh(year, token, isBusiness ? 'business' : 'private', spreadsheetId)
  }

  return (
    <section className="mx-auto w-full max-w-6xl px-5 py-8 md:px-8">
      <header className="mb-6 border-b border-stone-200 pb-5">
        <p className="mb-2 text-xs font-semibold uppercase text-emerald-800">Contabilità, controllo e chiusure</p>
        <h1 className="text-2xl font-semibold text-stone-900">Controllo contabile</h1>
        <p className="mt-2 text-sm text-stone-600">Riconcilia movimenti, monitora le partite aperte e prepara assestamenti e chiusure per l’esercizio {year}.</p>
      </header>

      {!token && <p className="mb-5 border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Accedi a GAS per caricare documenti, salvare le riconciliazioni e applicare i blocchi contabili.</p>}
      {!spreadsheetId && <p className="mb-5 border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Seleziona un’entità contabile dalle impostazioni.</p>}
      {chartError && <p className="mb-5 border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status">Piano dei Conti non disponibile: si useranno i conti già presenti in Prima Nota. {chartError}</p>}

      <div className="mb-6 flex flex-wrap border-b border-stone-300" role="tablist" aria-label="Controllo contabile">
        {tabs.map((item) => (
          <button
            key={item.id}
            id={`accounting-tab-${item.id}`}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            aria-controls={`accounting-panel-${item.id}`}
            className={`min-h-11 border-b-2 px-4 py-3 text-sm font-medium ${tab === item.id ? 'border-emerald-800 text-emerald-900' : 'border-transparent text-stone-600 hover:text-stone-900'}`}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div id={`accounting-panel-${tab}`} role="tabpanel" aria-labelledby={`accounting-tab-${tab}`}>
        {tab === 'banche' && (
          <BankAndDuePanel
            key={`bank-${spreadsheetId || 'none'}-${year}`}
            year={year}
            token={token}
            spreadsheetId={spreadsheetId}
            entity={isBusiness ? 'business' : 'private'}
            accounts={accounts}
            managements={managements}
            transactions={transactions}
            onLedgerChanged={refreshLedger}
          />
        )}
        {tab === 'beni' && (
          <AssetsAccrualsPanel
            key={`assets-${spreadsheetId || 'none'}`}
            year={year}
            token={token}
            spreadsheetId={spreadsheetId}
            entity={isBusiness ? 'business' : 'private'}
            accounts={accounts}
            onLedgerChanged={refreshLedger}
          />
        )}
        {tab === 'chiusure' && (
          <ClosingControlsPanel
            key={`closing-${spreadsheetId || 'none'}-${year}`}
            year={year}
            token={token}
            spreadsheetId={spreadsheetId}
            entity={isBusiness ? 'business' : 'private'}
            entityName={activeEntity?.nomeEntita || ''}
            transactions={allTransactions}
            accountNatures={accountNatures}
            chartLoading={loadingChart}
            onLedgerChanged={refreshLedger}
          />
        )}
      </div>
    </section>
  )
}
