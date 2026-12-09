import type { ReactNode } from 'react'
import { lazy, Suspense, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Capacitor } from '@capacitor/core'
import { BrowserRouter, HashRouter, Navigate, NavLink, Route, Routes } from 'react-router-dom'
import { buildAccountingReportsForYear } from './domain/accounting'
import type { PermissionKey } from './domain/permissions'
import { OfflineSyncController } from './offline/OfflineSyncController'
import { getCompanyProfile, getWorkspaceSetupStatus, initializeWorkspace, logoutFromGas, saveCompanyProfile, type GasLoginResponse } from './api/ledgerApi'
import {
  chooseGoogleDriveDestination,
  createWorkspaceDriveFolder,
  preloadGoogleDrivePicker,
  shareWorkspaceFolderWithBackend,
  type CreatedDriveFolder,
  type GoogleDriveDestination,
} from './api/googleDrivePicker'
import { AuthPage } from './features/auth/AuthPage'
import { useGasSessionStore } from './stores/gasSessionStore'
import { useEntityStore } from './stores/entityStore'
import { useLedgerStore } from './stores/ledgerStore'
import { useOfflineSyncStore } from './stores/offlineSyncStore'
import { defaultCompanyProfile, hasCustomCompanyProfile, useProfileStore } from './stores/profileStore'

const navigation: Array<{
  label: string
  to: string
  permissions: PermissionKey[]
  profile?: 'private' | 'business'
}> = [
  { label: 'Dashboard', to: '/', permissions: ['dashboard.view'] },
  { label: 'Partita doppia', to: '/partita-doppia', permissions: ['ledger.write'] },
  { label: 'Bilancio', to: '/bilancio', permissions: ['reports.read', 'reports.export'] },
  { label: 'Contabilità e controlli', to: '/controllo', permissions: ['ledger.read', 'ledger.write', 'ledger.lock_close'] },
  { label: 'Fatturazione', to: '/fatturazione', permissions: ['invoicing.read', 'invoicing.write'], profile: 'business' },
  { label: 'Spese', to: '/spese', permissions: ['expenses.read', 'expenses.write'], profile: 'business' },
  { label: 'Paghe e collaboratori', to: '/paghe', permissions: ['payroll.read_all', 'payroll.write'], profile: 'business' },
  { label: 'Tasse e scadenze', to: '/tasse', permissions: ['tax.read', 'tax.write'] },
  { label: 'Analisi storiche', to: '/analisi', permissions: ['analysis.read'], profile: 'private' },
  { label: 'Impostazioni', to: '/impostazioni', permissions: ['settings.entity_write', 'settings.users_manage'] },
]

const DashboardPage = lazy(() => import('./features/dashboard/DashboardPage').then((module) => ({ default: module.DashboardPage })))
const TransactionForm = lazy(() => import('./features/ledger/TransactionForm').then((module) => ({ default: module.TransactionForm })))
const ReportsPage = lazy(() => import('./features/reports/ReportsPage').then((module) => ({ default: module.ReportsPage })))
const HistoricalAnalysisPage = lazy(() => import('./features/analysis/HistoricalAnalysisPage').then((module) => ({ default: module.HistoricalAnalysisPage })))
const InvoicesPage = lazy(() => import('./features/invoicing/InvoicesPage').then((module) => ({ default: module.InvoicesPage })))
const ExpensesPage = lazy(() => import('./features/expenses/ExpensesPage').then((module) => ({ default: module.ExpensesPage })))
const TaxPage = lazy(() => import('./features/tax/TaxPage').then((module) => ({ default: module.TaxPage })))
const CompanySettingsPage = lazy(() => import('./features/settings/CompanySettingsPage').then((module) => ({ default: module.CompanySettingsPage })))
const PayrollPage = lazy(() => import('./features/payroll/PayrollPage').then((module) => ({ default: module.PayrollPage })))
const AccountingControlPage = lazy(() => import('./features/accounting/AccountingControlPage').then((module) => ({ default: module.AccountingControlPage })))

function BusinessOnly({ children }: { children: ReactNode }) {
  const activeEntity = useEntityStore((state) => state.entities.find(
    (entity) => entity.spreadsheetId === state.activeSpreadsheetId,
  ))
  return activeEntity?.tipologia === 'Azienda' ? <>{children}</> : <Navigate to="/" replace />
}

function PrivateOnly({ children }: { children: ReactNode }) {
  const activeEntity = useEntityStore((state) => state.entities.find(
    (entity) => entity.spreadsheetId === state.activeSpreadsheetId,
  ))
  return activeEntity?.tipologia !== 'Azienda' ? <>{children}</> : <Navigate to="/" replace />
}

function PermissionOnly({
  children,
  permissions,
  fallbackPath,
  allowWithoutEntity = false,
}: {
  children: ReactNode
  permissions: PermissionKey[]
  fallbackPath: string
  allowWithoutEntity?: boolean
}) {
  const activeEntityId = useEntityStore((state) => state.activeEntityId)
  const entitiesLoading = useEntityStore((state) => state.loading)
  const activeEntity = useEntityStore((state) => state.entities.find((entity) => entity.id === activeEntityId))
  const storedPermissions = useGasSessionStore((state) => state.permissionsByEntity[activeEntityId || ''])
  const token = useGasSessionStore((state) => state.token)

  if (token && entitiesLoading) {
    return <p className="mx-auto max-w-6xl px-5 py-8 text-sm text-stone-500 md:px-8" role="status">Caricamento autorizzazioni…</p>
  }
  if (!activeEntity) return allowWithoutEntity ? <>{children}</> : <Navigate to={fallbackPath} replace />

  const effectivePermissions = activeEntity.permissions || storedPermissions
  return permissions.some((permission) => effectivePermissions?.[permission] === true)
    ? <>{children}</>
    : <Navigate to={fallbackPath} replace />
}

function SessionControl() {
  const token = useGasSessionStore((state) => state.token)
  const user = useGasSessionStore((state) => state.user)
  const clearToken = useGasSessionStore((state) => state.clearToken)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleLogout() {
    if (!token) return
    setSubmitting(true)
    setError('')
    try {
      await logoutFromGas(token)
      clearToken()
    } catch (logoutError) {
      setError(logoutError instanceof Error ? logoutError.message : 'Uscita da GAS non riuscita.')
    } finally {
      setSubmitting(false)
    }
  }

  if (token) {
    return (
      <div className="flex items-center gap-3">
        <span className="hidden max-w-48 truncate text-sm text-stone-600 sm:inline" title={user?.fullName || user?.email || undefined}>
          {user?.fullName || user?.email || 'Account'}
        </span>
        <button type="button" disabled={submitting} className="text-sm font-medium text-emerald-900 underline disabled:opacity-50" onClick={() => void handleLogout()}>
          {submitting ? 'Uscita…' : 'Esci'}
        </button>
        {error && <p className="mt-1 text-xs text-rose-700" role="alert">{error}</p>}
      </div>
    )
  }

  return null
}

function WorkspaceSetupGate({ onReady }: { onReady: () => void }) {
  const token = useGasSessionStore((state) => state.token)
  const clearToken = useGasSessionStore((state) => state.clearToken)
  const hasEntities = useEntityStore((state) => state.entities.length > 0)
  const activeEntity = useEntityStore((state) => state.entities.find(
    (entity) => entity.spreadsheetId === state.activeSpreadsheetId,
  ))
  const activeProfile = activeEntity?.tipologia === 'Azienda' ? 'business' : 'private'
  const setActiveProfile = useProfileStore((state) => state.setActiveProfile)
  const [workspaceStatus, setWorkspaceStatus] = useState<{
    token: string
    setupRequired: boolean
    username: string
    gasOwnerEmail: string
    error?: string
  } | null>(null)
  const [destination, setDestination] = useState<GoogleDriveDestination | null>(null)
  const [createdFolder, setCreatedFolder] = useState<CreatedDriveFolder | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [choosingDestination, setChoosingDestination] = useState(false)
  const [shareConfirmed, setShareConfirmed] = useState(false)
  const [setupError, setSetupError] = useState('')
  const [completedWorkspace, setCompletedWorkspace] = useState<{
    token: string
    folderUrl: string
    spreadsheetUrl: string
  } | null>(null)
  const [retryCount, setRetryCount] = useState(0)

  useEffect(() => {
    if (!token || activeProfile !== 'business' || hasEntities) return

    let active = true
    getWorkspaceSetupStatus(token)
      .then(({ setupRequired: required, username, gasOwnerEmail }) => {
        if (active) setWorkspaceStatus({
          token,
          setupRequired: required,
          username,
          gasOwnerEmail,
          error: required && !gasOwnerEmail
            ? 'Il deployment GAS non comunica l’account autorizzato. Configura APP_GAS_OWNER_EMAIL e pubblica una nuova versione.'
            : undefined,
        })
      })
      .catch((statusError: unknown) => {
        if (!active) return
        const rawMessage = statusError instanceof Error ? statusError.message : 'Impossibile verificare lo spazio aziendale.'
        const message = rawMessage.includes('Azione non supportata')
          ? 'Il backend GAS online non è aggiornato. Pubblica una nuova versione Apps Script con le API di configurazione Drive.'
          : rawMessage
        setWorkspaceStatus({ token, setupRequired: false, username: '', gasOwnerEmail: '', error: message })
        if (message.includes('SESSION_EXPIRED')) clearToken()
      })
    return () => { active = false }
  }, [activeProfile, clearToken, hasEntities, retryCount, token])

  const currentStatus = workspaceStatus?.token === token ? workspaceStatus : null
  const checking = Boolean(token && activeProfile === 'business' && !hasEntities && !currentStatus)
  const setupRequired = currentStatus?.setupRequired ?? false
  const statusError = currentStatus?.error ?? ''
  const currentCompletedWorkspace = completedWorkspace?.token === token ? completedWorkspace : null

  useEffect(() => {
    if (!token || activeProfile !== 'business' || hasEntities || !setupRequired || Capacitor.isNativePlatform()) return

    let active = true
    void preloadGoogleDrivePicker().catch((error: unknown) => {
      if (active) setSetupError(error instanceof Error ? error.message : 'Configurazione Google Drive non riuscita.')
    })
    return () => { active = false }
  }, [activeProfile, hasEntities, setupRequired, token])

  async function handleChooseDestination() {
    if (Capacitor.isNativePlatform()) {
      setSetupError('Per creare lo spazio Drive, completa la configurazione dal browser web. Potrai poi usare lo spazio anche nell’app Android.')
      return
    }
    setChoosingDestination(true)
    setSetupError('')
    try {
      const selectedDestination = await chooseGoogleDriveDestination()
      if (!selectedDestination) return
      const sameDestination = destination?.accountEmail === selectedDestination.accountEmail
        && destination.parentFolder.id === selectedDestination.parentFolder.id
      setDestination(selectedDestination)
      if (!sameDestination) {
        setCreatedFolder(null)
        setShareConfirmed(false)
      }
    } catch (selectionError) {
      setSetupError(selectionError instanceof Error ? selectionError.message : 'Selezione Google Drive non riuscita.')
    } finally {
      setChoosingDestination(false)
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token || !destination || !currentStatus?.gasOwnerEmail) return
    setSubmitting(true)
    setSetupError('')
    try {
      const workspaceFolder = createdFolder || await createWorkspaceDriveFolder(
        destination.accessToken,
        destination.parentFolder.id,
        `Gestionale contabile - ${currentStatus.username || 'Azienda'}`,
      )
      setCreatedFolder(workspaceFolder)
      await shareWorkspaceFolderWithBackend(
        destination.accessToken,
        workspaceFolder.id,
        currentStatus.gasOwnerEmail,
      )
      const workspace = await initializeWorkspace(token, workspaceFolder.id)
      setWorkspaceStatus({
        token,
        setupRequired: workspace.setupRequired,
        username: currentStatus.username,
        gasOwnerEmail: currentStatus.gasOwnerEmail,
      })
      setCompletedWorkspace({ token, folderUrl: workspace.folderUrl, spreadsheetUrl: workspace.spreadsheetUrl })
      onReady()
    } catch (setupError) {
      setSetupError(setupError instanceof Error ? setupError.message : 'Impossibile creare lo spazio aziendale.')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleWorkspaceLogout() {
    if (!token) return
    try {
      await logoutFromGas(token)
      clearToken()
    } catch (logoutError) {
      setSetupError(logoutError instanceof Error ? logoutError.message : 'Uscita da GAS non riuscita.')
    }
  }

  if (!token || activeProfile !== 'business' || hasEntities || checking || (!setupRequired && !currentCompletedWorkspace && !statusError)) return null

  if (statusError && !setupRequired && !currentCompletedWorkspace) {
    return (
      <div className="fixed inset-0 z-50 grid place-items-center bg-stone-950/50 p-4">
        <section className="w-full max-w-lg bg-white p-6 shadow-xl" role="alert">
          <h2 className="text-lg font-semibold text-stone-900">Verifica dello spazio aziendale non riuscita</h2>
          <p className="mt-2 text-sm text-rose-700">{statusError}</p>
          <div className="mt-5 flex gap-3">
            <button type="button" className="min-h-10 bg-emerald-800 px-4 text-sm font-medium text-white" onClick={() => setRetryCount((count) => count + 1)}>Riprova</button>
            <button type="button" className="min-h-10 border border-stone-300 px-4 text-sm text-stone-700" onClick={() => setActiveProfile('private')}>Torna a Privato</button>
          </div>
        </section>
      </div>
    )
  }

  if (!setupRequired) {
    return (
      <div className="fixed inset-0 z-50 grid place-items-center bg-stone-950/50 p-4">
        <section className="w-full max-w-lg bg-white p-6 shadow-xl" role="status">
          <h2 className="text-lg font-semibold text-stone-900">Spazio aziendale creato</h2>
          <p className="mt-2 text-sm text-stone-600">Cartelle e registri sono pronti.</p>
          <div className="mt-4 flex flex-wrap gap-4 text-sm">
            <a className="font-medium text-emerald-800 underline" href={currentCompletedWorkspace?.folderUrl} target="_blank" rel="noreferrer">Apri cartella</a>
            <a className="font-medium text-emerald-800 underline" href={currentCompletedWorkspace?.spreadsheetUrl} target="_blank" rel="noreferrer">Apri foglio contabile</a>
          </div>
          <button type="button" className="mt-5 min-h-10 bg-emerald-800 px-4 text-sm font-medium text-white" onClick={() => setCompletedWorkspace(null)}>
            Continua
          </button>
        </section>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-stone-950/50 p-4">
      <section className="w-full max-w-lg bg-white p-6 shadow-xl" role="dialog" aria-modal="true" aria-labelledby="workspace-setup-title">
        <h2 id="workspace-setup-title" className="text-lg font-semibold text-stone-900">Crea lo spazio aziendale</h2>
        <p className="mt-2 text-sm text-stone-600">
          Scegli l’account Google e la cartella in cui creare il nuovo spazio. I dati iniziali saranno vuoti.
          Creeremo il foglio contabile e le cartelle per fatture emesse, ricevute, estratti conto e documenti.
        </p>
      <form onSubmit={handleSubmit} className="mt-5 grid gap-3">
        <button type="button" disabled={choosingDestination || submitting} className="min-h-11 border border-stone-300 px-4 text-left text-sm text-stone-800 disabled:opacity-50" onClick={() => void handleChooseDestination()}>
          {choosingDestination ? 'Apertura di Google Drive…' : destination ? 'Cambia account o cartella Drive' : 'Scegli account e cartella Drive'}
        </button>
        {destination && (
          <p className="text-sm text-stone-600" role="status">
            Account: <strong>{destination.accountEmail}</strong><br />
            Cartella scelta: <strong>{destination.parentFolder.name}</strong>
            {createdFolder && <><br />Nuova cartella: <strong>{createdFolder.name}</strong></>}
          </p>
        )}
        {currentStatus?.gasOwnerEmail && (
          <label className="flex items-start gap-2 text-xs text-stone-600">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={shareConfirmed}
              onChange={(event) => setShareConfirmed(event.target.checked)}
            />
            <span>
              Autorizzo la condivisione della sola nuova cartella con {currentStatus.gasOwnerEmail}, necessaria perché il gestionale possa aggiornare i fogli.
            </span>
          </label>
        )}
        {statusError && <p className="text-sm text-rose-700" role="alert">{statusError}</p>}
        {setupError && <p className="text-sm text-rose-700" role="alert">{setupError}</p>}
        <button type="submit" disabled={submitting || choosingDestination || !destination || !shareConfirmed || !currentStatus?.gasOwnerEmail} className="min-h-11 bg-emerald-800 px-4 text-sm font-medium text-white disabled:opacity-50">
          {submitting ? 'Creazione in corso…' : createdFolder ? 'Completa creazione' : 'Crea cartella e fogli'}
        </button>
          <button type="button" disabled={submitting} className="min-h-10 text-sm text-stone-600 underline disabled:opacity-50" onClick={() => void handleWorkspaceLogout()}>
            Esci e accedi con un altro account
          </button>
          <button type="button" disabled={submitting} className="min-h-10 text-sm text-stone-600 underline disabled:opacity-50" onClick={() => setActiveProfile('private')}>
            Torna a Privato
          </button>
        </form>
      </section>
    </div>
  )
}

function AppShell() {
  const entities = useEntityStore((state) => state.entities)
  const activeEntityId = useEntityStore((state) => state.activeEntityId)
  const activeSpreadsheetId = useEntityStore((state) => state.activeSpreadsheetId)
  const entitiesLoading = useEntityStore((state) => state.loading)
  const loadEntities = useEntityStore((state) => state.loadEntities)
  const clearEntities = useEntityStore((state) => state.clearEntities)
  const selectEntity = useEntityStore((state) => state.selectEntity)
  const activeEntity = entities.find((entity) => entity.id === activeEntityId)
  const activeProfile = activeEntity?.tipologia === 'Azienda' ? 'business' : 'private'
  const year = useLedgerStore((state) => state.selectedYear)
  const setYear = useLedgerStore((state) => state.setSelectedYear)
  const transactions = useLedgerStore((state) => state.transactions)
  const historyTransactions = useLedgerStore((state) => state.historyTransactions)
  const refresh = useLedgerStore((state) => state.refresh)
  const ledgerError = useLedgerStore((state) => state.error)
  const online = useOfflineSyncStore((state) => state.online)
  const syncing = useOfflineSyncStore((state) => state.syncing)
  const pending = useOfflineSyncStore((state) => state.pending)
  const token = useGasSessionStore((state) => state.token)
  const clearToken = useGasSessionStore((state) => state.clearToken)
  const permissionsByEntity = useGasSessionStore((state) => state.permissionsByEntity)
  const setCompanyProfileForSpreadsheet = useProfileStore((state) => state.setCompanyProfileForSpreadsheet)
  const setCompanyProfileStatus = useProfileStore((state) => state.setCompanyProfileStatus)
  const [profileRetryCount, setProfileRetryCount] = useState(0)
  const reports = useMemo(
    () => buildAccountingReportsForYear([...historyTransactions, ...transactions], year),
    [historyTransactions, transactions, year],
  )
  const years = Array.from({ length: 10 }, (_, index) => new Date().getFullYear() + 1 - index)
  const effectivePermissions = activeEntity?.permissions || permissionsByEntity[activeEntityId || '']
  const visibleNavigation = navigation
    .filter((item) => (!item.profile || item.profile === activeProfile)
      && (!activeEntity
        ? item.to === '/impostazioni'
        : item.permissions.some((permission) => effectivePermissions?.[permission] === true)))
    .map(({ label, to }) => ({ label, to }))
  const fallbackPath = visibleNavigation[0]?.to ?? '/access-denied'

  useEffect(() => {
    if (token) void loadEntities(token)
    else clearEntities()
  }, [clearEntities, loadEntities, token])

  useEffect(() => {
    if (!token || !activeSpreadsheetId) {
      setCompanyProfileStatus('idle')
      return
    }

    let active = true
    setCompanyProfileStatus('loading')
    void (async () => {
      try {
        const { profile } = await getCompanyProfile(token, activeSpreadsheetId)
        if (!active) return
        if (profile) {
          setCompanyProfileForSpreadsheet(profile, activeSpreadsheetId)
          return
        }

        const previous = useProfileStore.getState()
        const migrateLocalProfile = previous.companyProfileSpreadsheetId === null
          && hasCustomCompanyProfile(previous.companyProfile)
        if (migrateLocalProfile) {
          const migratedProfile = await saveCompanyProfile(token, previous.companyProfile, activeSpreadsheetId)
          if (active) setCompanyProfileForSpreadsheet(migratedProfile, activeSpreadsheetId, true)
        } else {
          setCompanyProfileForSpreadsheet(defaultCompanyProfile, activeSpreadsheetId)
        }
      } catch (error) {
        if (!active) return
        const message = error instanceof Error ? error.message : 'Impossibile caricare le impostazioni da Google Drive.'
        setCompanyProfileStatus('error', message)
        if (message.includes('SESSION_EXPIRED')) clearToken()
      }
    })()
    return () => { active = false }
  }, [activeSpreadsheetId, clearToken, profileRetryCount, setCompanyProfileForSpreadsheet, setCompanyProfileStatus, token])

  useEffect(() => {
    void refresh(year, token, activeProfile, activeSpreadsheetId)
  }, [activeProfile, activeSpreadsheetId, refresh, token, year])

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900 md:flex">
      <OfflineSyncController />
      <aside className="border-b border-stone-200 bg-white md:min-h-screen md:w-64 md:border-b-0 md:border-r">
        <div className="flex h-16 items-center gap-3 px-5 md:h-20">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" aria-hidden="true" className="size-9 shrink-0" />
          <span className="font-semibold">Gestionale contabile</span>
        </div>
        <nav aria-label="Navigazione principale" className="grid grid-cols-2 gap-1 px-3 pb-3 sm:flex sm:flex-wrap md:block md:px-3 md:py-4">
          {visibleNavigation.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `block min-h-11 px-3 py-3 text-sm sm:shrink-0 md:min-h-0 md:py-2 ${isActive
                  ? 'bg-emerald-50 font-semibold text-emerald-900'
                  : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="flex min-h-16 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-stone-200 bg-white px-5 py-2 md:flex-nowrap md:px-8">
          <div className="flex items-center gap-2 text-sm">
            <label className="flex items-center gap-2 text-stone-600">
              <span className="hidden sm:inline">Esercizio</span>
              <select aria-label="Esercizio contabile" className="min-h-10 border border-stone-300 bg-white px-3 text-stone-900 focus:border-emerald-700 focus:outline-none" value={year} onChange={(event) => setYear(Number(event.target.value))}>
                {years.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            <span className="text-xs text-stone-500" role="status">{syncing ? 'Sincronizzazione…' : online ? (pending ? `${pending} in coda` : ledgerError ? 'Dati non aggiornati' : 'Online') : `Offline · ${pending} in coda`}</span>
          </div>
          <label className="flex items-center gap-3 text-sm">
            <span className="hidden text-stone-600 sm:inline">Entità</span>
            <select
              aria-label="Entità contabile attiva"
              className="min-h-10 max-w-56 border border-stone-300 bg-white px-3 text-sm text-stone-900 focus:border-emerald-700 focus:outline-none"
              value={activeEntityId || ''}
              disabled={!token || entitiesLoading || !entities.length}
              onChange={(event) => selectEntity(event.target.value)}
            >
              {!entities.length && <option value="">{token ? 'Nessuna entità' : 'Accedi a GAS'}</option>}
              {entities.map((entity) => (
                <option key={entity.id} value={entity.id}>{entity.nomeEntita} · {entity.tipologia}</option>
              ))}
            </select>
          </label>
          <SessionControl />
        </header>

        <WorkspaceSetupGate onReady={() => void refresh(year, token, activeProfile, activeSpreadsheetId)} />

        <Suspense fallback={<div className="mx-auto w-full max-w-6xl px-5 py-10 text-sm text-stone-500 md:px-8">Caricamento vista…</div>}>
          <Routes>
            <Route path="/" element={<PermissionOnly permissions={['dashboard.view']} fallbackPath={fallbackPath}><DashboardPage /></PermissionOnly>} />
            <Route path="/partita-doppia" element={<PermissionOnly permissions={['ledger.write']} fallbackPath={fallbackPath}>{activeSpreadsheetId
              ? <TransactionForm key={`${activeSpreadsheetId}-${year}`} year={year} entity={activeProfile} spreadsheetId={activeSpreadsheetId} accounts={reports.conti} managements={reports.gestioni} onSaved={() => void refresh(year, token, activeProfile, activeSpreadsheetId)} />
              : <p className="mx-auto max-w-6xl px-5 py-8 text-sm text-stone-600 md:px-8">Crea o seleziona un’entità dalle Impostazioni.</p>}</PermissionOnly>} />
            <Route path="/bilancio" element={<PermissionOnly permissions={['reports.read', 'reports.export']} fallbackPath={fallbackPath}><ReportsPage /></PermissionOnly>} />
            <Route path="/controllo" element={<PermissionOnly permissions={['ledger.read', 'ledger.write', 'ledger.lock_close']} fallbackPath={fallbackPath}><AccountingControlPage year={year} /></PermissionOnly>} />
            <Route path="/analisi" element={<PermissionOnly permissions={['analysis.read']} fallbackPath={fallbackPath}><PrivateOnly><HistoricalAnalysisPage /></PrivateOnly></PermissionOnly>} />
            <Route path="/fatturazione" element={<PermissionOnly permissions={['invoicing.read', 'invoicing.write']} fallbackPath={fallbackPath}><BusinessOnly><InvoicesPage key={year} year={year} /></BusinessOnly></PermissionOnly>} />
            <Route path="/spese" element={<PermissionOnly permissions={['expenses.read', 'expenses.write']} fallbackPath={fallbackPath}><BusinessOnly><ExpensesPage key={year} year={year} /></BusinessOnly></PermissionOnly>} />
            <Route path="/paghe" element={<PermissionOnly permissions={['payroll.read_all', 'payroll.write']} fallbackPath={fallbackPath}><BusinessOnly><PayrollPage key={year} year={year} /></BusinessOnly></PermissionOnly>} />
            <Route path="/tasse" element={<PermissionOnly permissions={['tax.read', 'tax.write']} fallbackPath={fallbackPath}><TaxPage /></PermissionOnly>} />
            <Route path="/impostazioni" element={<PermissionOnly permissions={['settings.entity_write', 'settings.users_manage']} fallbackPath={fallbackPath} allowWithoutEntity><CompanySettingsPage onRetryProfileLoad={() => setProfileRetryCount((count) => count + 1)} /></PermissionOnly>} />
            <Route path="/access-denied" element={<p className="mx-auto max-w-6xl px-5 py-8 text-sm text-stone-600 md:px-8" role="alert">Non hai permessi per accedere alle sezioni disponibili per questa entità.</p>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </div>
    </div>
  )
}

function AppGate() {
  const token = useGasSessionStore((state) => state.token)
  const setSession = useGasSessionStore((state) => state.setSession)
  const isPublicQuotePortal = new URLSearchParams(window.location.search).has('portal')

  if (!token && !isPublicQuotePortal) {
    return <AuthPage onAuthenticated={(session: GasLoginResponse) => setSession(session.token, session.user)} />
  }
  return <AppShell />
}

function App() {
  return Capacitor.isNativePlatform() ? (
    <HashRouter><AppGate /></HashRouter>
  ) : (
    <BrowserRouter basename={import.meta.env.BASE_URL}><AppGate /></BrowserRouter>
  )
}

export default App
