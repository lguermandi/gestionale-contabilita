import { Fragment, useMemo, useRef, useState } from 'react'
import { buildAccountingReportsForYear } from '../../domain/accounting'
import { useGasSessionStore } from '../../stores/gasSessionStore'
import { useLedgerStore } from '../../stores/ledgerStore'
import { useEntityStore } from '../../stores/entityStore'
import { buildBalanceSheetSections, shouldShowSubsectionTotals, type BalanceAccountRow, type BalanceSection, type BalanceRow } from './balanceSheet'
import { buildCashFlowStatement, type CashFlowSection, type CashFlowStatement } from './cashFlow'
import { buildIncomeStatement, buildPrivateIncomeStatement, type IncomeStatement, type IncomeStatementSection, type PrivateIncomeStatement } from './incomeStatement'
import { ReportExportActions, type ReportExportData } from './ReportExport'

const euro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' })
const balanceNumber = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' })
const balanceAmount = (amount: number | null) => amount === null ? '—' : amount === 0 ? '—' : balanceNumber.format(amount)

export function ReportsPage() {
  const transactions = useLedgerStore((state) => state.transactions)
  const historyTransactions = useLedgerStore((state) => state.historyTransactions)
  const historyLoading = useLedgerStore((state) => state.historyLoading)
  const historyError = useLedgerStore((state) => state.historyError)
  const year = useLedgerStore((state) => state.selectedYear)
  const loading = useLedgerStore((state) => state.loading)
  const error = useLedgerStore((state) => state.error)
  const token = useGasSessionStore((state) => state.token)
  const activeEntity = useEntityStore((state) => state.entities.find((entity) => entity.id === state.activeEntityId))
  const isPrivateEntity = activeEntity?.tipologia !== 'Azienda'
  const reportTransactions = useMemo(() => [...historyTransactions, ...transactions], [historyTransactions, transactions])
  const reports = useMemo(() => buildAccountingReportsForYear(reportTransactions, year), [reportTransactions, year])
  const incomeStatement = useMemo(() => buildIncomeStatement(reports.contoEconomico.righe), [reports.contoEconomico.righe])
  const privateIncomeStatement = useMemo(() => buildPrivateIncomeStatement(reports.contoEconomico.righe), [reports.contoEconomico.righe])
  const [view, setView] = useState<'sp' | 'ce' | 'liquidita'>('sp')
  const [incomeView, setIncomeView] = useState<'scalar' | 'opposed'>('scalar')
  const [balanceView, setBalanceView] = useState<'scalar' | 'opposed'>('opposed')
  const reportRef = useRef<HTMLDivElement>(null)
  const previousStatus = historyLoading ? 'loading' : historyError ? 'error' : 'ready'
  const previousError = historyError ?? ''
  const { statoPatrimoniale } = reports

  const previousReports = useMemo(
    () => buildAccountingReportsForYear(historyTransactions, year - 1),
    [historyTransactions, year],
  )
  const previousBalance = previousReports.statoPatrimoniale
  const cashFlow = useMemo(() => buildCashFlowStatement(reports, previousReports), [reports, previousReports])
  const balanceSections = buildBalanceSheetSections(
    signedBalanceRows(statoPatrimoniale.attivita, statoPatrimoniale.passivita),
    signedBalanceRows(previousBalance.attivita, previousBalance.passivita),
  )
  const activitySections = balanceSections.activity
  const liabilitySections = balanceSections.liability
  const totalActivity = sumRows(activitySections.flatMap((section) => section.subsections.flatMap((subsection) => subsection.rows)), 'corrente')
  const totalLiability = sumRows(liabilitySections.flatMap((section) => section.subsections.flatMap((subsection) => subsection.rows)), 'corrente')
  const hasBalanceRows = statoPatrimoniale.attivita.length > 0 || statoPatrimoniale.passivita.length > 0
  const exportData = createReportExportData(view, year, {
    activitySections,
    liabilitySections,
    totalActivity,
    totalLiability,
    previousStatus,
    previousYear: year - 1,
    incomeStatement,
    privateIncomeStatement,
    isPrivateEntity,
    cashFlow,
  })

  return (
    <section className="mx-auto w-full max-w-6xl px-5 py-8 md:px-8">
      <div className="mb-6 border-b border-stone-200 pb-5">
        <p className="mb-2 text-xs font-semibold uppercase text-emerald-800">Situazione contabile</p>
        <h1 className="text-2xl font-semibold text-stone-900">Bilancio</h1>
        <p className="mt-2 text-sm text-stone-600">Stato Patrimoniale e Conto Economico dell’esercizio {year}.</p>
      </div>
      {error && <p className="mb-5 border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">{error}</p>}
      {!token && <p className="mb-5 border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Accedi a GAS dalla barra superiore per caricare i dati dell’esercizio.</p>}
      <div className="mb-5 flex border-b border-stone-300" role="tablist" aria-label="Prospetto di bilancio">
        <button role="tab" aria-selected={view === 'sp'} className={`border-b-2 px-4 py-3 text-sm font-medium ${view === 'sp' ? 'border-emerald-800 text-emerald-900' : 'border-transparent text-stone-500'}`} onClick={() => setView('sp')}>Stato Patrimoniale</button>
        <button role="tab" aria-selected={view === 'ce'} className={`border-b-2 px-4 py-3 text-sm font-medium ${view === 'ce' ? 'border-emerald-800 text-emerald-900' : 'border-transparent text-stone-500'}`} onClick={() => setView('ce')}>Conto Economico</button>
        <button role="tab" aria-selected={view === 'liquidita'} className={`border-b-2 px-4 py-3 text-sm font-medium ${view === 'liquidita' ? 'border-emerald-800 text-emerald-900' : 'border-transparent text-stone-500'}`} onClick={() => setView('liquidita')}>Liquidità</button>
      </div>
      {loading && <p className="mb-4 text-sm text-stone-500">Aggiornamento dati…</p>}
      <div className="mb-4 flex justify-end">
        <ReportExportActions data={exportData} reportRef={reportRef} />
      </div>

      {view === 'sp' ? (
        <div ref={reportRef}>
        <div className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-stone-200 bg-white px-5 py-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-800">Prospetto contabile · {year}</p>
              <h2 className="mt-1 text-xl font-semibold text-stone-900">Stato Patrimoniale</h2>
              <p className="mt-1 text-sm text-stone-500">Impieghi e fonti a confronto con l’esercizio precedente</p>
            </div>
            <div className="flex flex-col items-end gap-3">
              <div className="inline-flex border border-stone-300 p-1" role="group" aria-label="Forma dello stato patrimoniale">
                <button type="button" aria-pressed={balanceView === 'scalar'} className={`min-h-9 px-3 text-sm font-medium ${balanceView === 'scalar' ? 'bg-emerald-900 text-white' : 'text-stone-600 hover:bg-stone-100'}`} onClick={() => setBalanceView('scalar')}>Scalare</button>
                <button type="button" aria-pressed={balanceView === 'opposed'} className={`min-h-9 px-3 text-sm font-medium ${balanceView === 'opposed' ? 'bg-emerald-900 text-white' : 'text-stone-600 hover:bg-stone-100'}`} onClick={() => setBalanceView('opposed')}>Sezioni contrapposte</button>
              </div>
              <div className="flex items-center gap-2 text-xs text-stone-500">
                <span className="h-2 w-2 rounded-full bg-emerald-600" />
                Importi in euro
              </div>
            </div>
          </div>
          {balanceView === 'scalar' ? (
            <ScalarBalanceSheet
              activitySections={activitySections}
              liabilitySections={liabilitySections}
              totalActivity={totalActivity}
              totalLiability={totalLiability}
              previousReady={previousStatus === 'ready'}
              year={year}
              previousYear={year - 1}
            />
          ) : (
            <div className="grid items-stretch lg:grid-cols-2">
              <BalanceSide
                title="Investimenti"
                sections={activitySections}
                total={totalActivity}
                previousTotal={previousStatus === 'ready' ? sumRows(activitySections.flatMap((section) => section.subsections.flatMap((subsection) => subsection.rows)), 'precedente') : null}
                year={year}
                previousYear={year - 1}
                previousReady={previousStatus === 'ready'}
                side="activity"
              />
              <BalanceSide
                title="Fonti di finanziamento"
                sections={liabilitySections}
                total={totalLiability}
                previousTotal={previousStatus === 'ready' ? sumRows(liabilitySections.flatMap((section) => section.subsections.flatMap((subsection) => subsection.rows)), 'precedente') : null}
                year={year}
                previousYear={year - 1}
                previousReady={previousStatus === 'ready'}
                side="liability"
              />
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 bg-stone-50 px-5 py-4">
            <p className={`flex items-center gap-2 text-sm font-semibold ${!hasBalanceRows ? 'text-stone-500' : Math.abs(totalActivity - totalLiability) < 0.01 ? 'text-emerald-800' : 'text-rose-700'}`}>
            <span aria-hidden="true" className={`h-2 w-2 rounded-full ${!hasBalanceRows ? 'bg-stone-400' : Math.abs(totalActivity - totalLiability) < 0.01 ? 'bg-emerald-600' : 'bg-rose-600'}`} />
            {!hasBalanceRows ? 'Nessun saldo patrimoniale da esporre' : Math.abs(totalActivity - totalLiability) < 0.01 ? 'Stato Patrimoniale quadrato' : 'Stato Patrimoniale da verificare'}
            </p>
            {hasBalanceRows && Math.abs(totalActivity - totalLiability) >= 0.01 && (
            <p className="text-sm text-rose-700">
              Differenza: {balanceAmount(totalActivity - totalLiability)}
              {reports.quadratura.differenza !== 0
                ? ` · Dare − Avere in prima nota: ${balanceAmount(reports.quadratura.differenza)}`
                : ' · Le registrazioni risultano quadrate: verificare classificazione e saldi patrimoniali.'}
            </p>
            )}
          </div>
          {reports.quadratura.registrazioniNonQuadrate.length > 0 && (
            <p className="border-t border-rose-200 bg-rose-50 px-5 py-3 text-sm text-rose-800" role="alert">
              Prima nota: {reports.quadratura.registrazioniNonQuadrate.length} registrazioni non quadrate.
              {' '}{reports.quadratura.registrazioniNonQuadrate.slice(0, 3).map(({ data, differenza }) => (
                `${data || 'Data non valida'} (Dare − Avere: ${balanceAmount(differenza)})`
              )).join('; ')}
              {reports.quadratura.registrazioniNonQuadrate.length > 3
                ? `; altre ${reports.quadratura.registrazioniNonQuadrate.length - 3}`
                : ''}
            </p>
          )}
          {previousStatus === 'loading' && <p className="border-t border-stone-200 px-5 py-3 text-xs text-stone-500">Caricamento confronto {year - 1}…</p>}
          {previousStatus === 'error' && (
            <p className="border-t border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-900" role="status">
              Saldo di apertura e confronto {year - 1} incompleti: {previousError}
            </p>
          )}
        </div>
        </div>
      ) : view === 'ce' ? (
        <div ref={reportRef}>
        <IncomeStatementView
          statement={incomeStatement}
          privateStatement={privateIncomeStatement}
          isPrivate={isPrivateEntity}
          year={year}
          layout={incomeView}
          onLayoutChange={setIncomeView}
        />
        </div>
      ) : (
        <div ref={reportRef}>
        <CashFlowView
          statement={cashFlow}
          year={year}
          hasData={reports.saldi.length > 0}
          previousStatus={previousStatus}
          previousError={previousError}
        />
        </div>
      )}
    </section>
  )
}

function CashFlowView({
  statement,
  year,
  hasData,
  previousStatus,
  previousError,
}: {
  statement: CashFlowStatement
  year: number
  hasData: boolean
  previousStatus: 'loading' | 'error' | 'ready'
  previousError: string
}) {
  return (
    <section className="overflow-hidden border border-stone-200 bg-white shadow-sm">
      <header className="border-b border-stone-200 px-5 py-5">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-800">Prospetto contabile · {year}</p>
        <h2 className="mt-1 text-xl font-semibold text-stone-900">Rendiconto finanziario di liquidità</h2>
        <p className="mt-1 text-sm text-stone-500">Metodo indiretto · importi in euro</p>
      </header>
      <p className="border-b border-amber-200 bg-amber-50 px-5 py-3 text-xs leading-5 text-amber-950">
        Le voci sono classificate in base al nome dei conti. Verifica la classificazione e il raccordo prima di utilizzare il prospetto come rendiconto ufficiale.
      </p>
      {previousStatus === 'loading' && (
        <p className="border-b border-stone-200 px-5 py-3 text-xs text-stone-500">Caricamento dei saldi di apertura e del confronto {year - 1}…</p>
      )}
      {previousStatus === 'error' && (
        <p className="border-b border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-900" role="status">
          Saldi iniziali e confronto {year - 1} incompleti: {previousError}
        </p>
      )}
      {!hasData ? (
        <p className="px-5 py-10 text-center text-sm text-stone-500">Nessun dato contabile per questo esercizio.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="bg-stone-100 text-xs uppercase tracking-wide text-stone-600">
              <tr><th className="px-5 py-3 font-semibold">Voce</th><th className="px-5 py-3 text-right font-semibold">Esercizio {year}</th></tr>
            </thead>
            <tbody>
              <CashFlowTotalRow code="A)" label="Disponibilità monetaria iniziale" amount={statement.openingCash} />
              <CashFlowSectionRows section={statement.operating} />
              <CashFlowSectionRows section={statement.investing} />
              <CashFlowSectionRows section={statement.financing} />
              {statement.unclassified !== 0 && (
                <CashFlowTotalRow
                  label="Flussi non classificati / raccordo liquidità"
                  amount={statement.unclassified}
                  warning
                />
              )}
              <CashFlowTotalRow code="E)" label="Flusso monetario netto del periodo" amount={statement.netChange} />
            </tbody>
            <tfoot className="border-t-2 border-emerald-800 bg-emerald-50">
              <CashFlowTotalRow code="F)" label="Disponibilità monetaria finale" amount={statement.closingCash} />
            </tfoot>
          </table>
        </div>
      )}
    </section>
  )
}

function CashFlowSectionRows({ section }: { section: CashFlowSection }) {
  return (
    <>
      <tr className="border-y border-stone-300 bg-stone-100">
        <th className="px-5 py-2.5 text-left font-semibold text-stone-800">{section.code}) {section.title}</th>
        <td className="px-5 py-2.5 text-right font-semibold tabular-nums">{euro.format(section.total)}</td>
      </tr>
      {section.rows.map((row) => (
        <tr key={row.label} className="border-b border-dotted border-stone-200">
          <td className="px-5 py-2 pl-9 text-stone-700">{row.label}</td>
          <td className="px-5 py-2 text-right tabular-nums text-stone-700">{euro.format(row.amount)}</td>
        </tr>
      ))}
    </>
  )
}

function CashFlowTotalRow({
  code,
  label,
  amount,
  warning = false,
}: {
  code?: string
  label: string
  amount: number
  warning?: boolean
}) {
  return (
    <tr className={`border-b border-stone-200 font-semibold ${warning ? 'bg-amber-50 text-amber-900' : 'text-stone-800'}`}>
      <td className="px-5 py-2.5">{code && <span className="mr-2">{code}</span>}{label}</td>
      <td className="px-5 py-2.5 text-right tabular-nums">{euro.format(amount)}</td>
    </tr>
  )
}

function IncomeStatementView({
  statement,
  privateStatement,
  isPrivate,
  year,
  layout,
  onLayoutChange,
}: {
  statement: IncomeStatement
  privateStatement: PrivateIncomeStatement
  isPrivate: boolean
  year: number
  layout: 'scalar' | 'opposed'
  onLayoutChange: (layout: 'scalar' | 'opposed') => void
}) {
  const hasRows = statement.sections.some((section) => section.items.length > 0)
  if (isPrivate) {
    return <PrivateIncomeStatementView statement={privateStatement} year={year} />
  }

  return (
    <section className="overflow-hidden border border-stone-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-200 px-5 py-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-800">Prospetto contabile · {year}</p>
          <h2 className="mt-1 text-xl font-semibold text-stone-900">Conto economico</h2>
          <p className="mt-1 text-sm text-stone-500">Schema gestionale ispirato all’art. 2425 del Codice civile</p>
        </div>
        <div className="inline-flex border border-stone-300 p-1" role="group" aria-label="Forma del conto economico">
          <button type="button" aria-pressed={layout === 'scalar'} className={`min-h-9 px-3 text-sm font-medium ${layout === 'scalar' ? 'bg-emerald-900 text-white' : 'text-stone-600 hover:bg-stone-100'}`} onClick={() => onLayoutChange('scalar')}>Scalare</button>
          <button type="button" aria-pressed={layout === 'opposed'} className={`min-h-9 px-3 text-sm font-medium ${layout === 'opposed' ? 'bg-emerald-900 text-white' : 'text-stone-600 hover:bg-stone-100'}`} onClick={() => onLayoutChange('opposed')}>Sezioni contrapposte</button>
        </div>
      </header>
      <p className="border-b border-amber-200 bg-amber-50 px-5 py-3 text-xs leading-5 text-amber-950">
        La classificazione è indicativa e basata sul nome dei conti e sulla gestione: verifica le voci e completa quelle non mappate prima di usare il prospetto come bilancio civilistico.
      </p>
      {!hasRows ? (
        <p className="px-5 py-10 text-center text-sm text-stone-500">Nessun conto economico per questo esercizio.</p>
      ) : layout === 'scalar' ? (
        <ScalarIncomeStatement statement={statement} />
      ) : (
        <OpposedIncomeStatement statement={statement} />
      )}
    </section>
  )
}

function PrivateIncomeStatementView({ statement, year }: { statement: PrivateIncomeStatement; year: number }) {
  const hasRows = statement.incomeGroups.length > 0 || statement.expenseGroups.length > 0
  return (
    <section className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm">
      <header className="border-b border-stone-200 bg-gradient-to-r from-emerald-50 via-white to-amber-50 px-5 py-6 sm:px-7">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-800">Riepilogo personale · {year}</p>
        <h2 className="mt-1 text-2xl font-semibold text-stone-900">Entrate e uscite</h2>
        <p className="mt-1 text-sm text-stone-600">Una panoramica semplice del risultato economico personale dell’anno.</p>
      </header>
      {!hasRows ? (
        <p className="px-5 py-10 text-center text-sm text-stone-500">Nessun movimento economico per questo esercizio.</p>
      ) : (
        <>
          <div className="grid gap-3 border-b border-stone-200 bg-stone-50/70 p-4 sm:grid-cols-3 sm:p-5">
            <PrivateIncomeSummary label="Entrate" amount={statement.incomeTotal} color="emerald" />
            <PrivateIncomeSummary label="Uscite" amount={statement.expenseTotal} color="orange" />
            <PrivateIncomeSummary label="Risultato dell’anno" amount={statement.result} color={statement.result >= 0 ? 'blue' : 'rose'} />
          </div>
          <div className="grid lg:grid-cols-2">
            <PrivateIncomeGroups title="Da dove arrivano le entrate" groups={statement.incomeGroups} side="income" />
            <PrivateIncomeGroups title="Come sono distribuite le uscite" groups={statement.expenseGroups} side="expense" />
          </div>
        </>
      )}
    </section>
  )
}

function PrivateIncomeSummary({
  label,
  amount,
  color,
}: {
  label: string
  amount: number
  color: 'emerald' | 'orange' | 'blue' | 'rose'
}) {
  const palette = {
    emerald: 'border-emerald-200 bg-emerald-50 text-emerald-950',
    orange: 'border-orange-200 bg-orange-50 text-orange-950',
    blue: 'border-sky-200 bg-sky-50 text-sky-950',
    rose: 'border-rose-200 bg-rose-50 text-rose-950',
  }[color]
  return (
    <div className={`rounded-lg border px-4 py-4 ${palette}`}>
      <p className="text-xs font-semibold uppercase tracking-wide opacity-75">{label}</p>
      <p className="mt-2 text-xl font-bold tabular-nums">{euro.format(amount)}</p>
    </div>
  )
}

function PrivateIncomeGroups({
  title,
  groups,
  side,
}: {
  title: string
  groups: PrivateIncomeStatement['incomeGroups']
  side: 'income' | 'expense'
}) {
  const palette = side === 'income'
    ? 'border-b border-stone-200 bg-emerald-50 text-emerald-950'
    : 'border-b border-stone-200 bg-orange-50 text-orange-950'
  return (
    <section className={side === 'expense' ? 'border-t border-stone-200 lg:border-l lg:border-t-0' : ''}>
      <h3 className={`px-5 py-3 text-xs font-bold uppercase tracking-wider ${palette}`}>{title}</h3>
      {groups.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-stone-400">Nessun movimento</p>
      ) : groups.map((group) => (
        <div key={group.title} className="border-b border-stone-100">
          <div className="flex items-center justify-between gap-3 bg-stone-50 px-5 py-2.5">
            <h4 className="text-sm font-semibold text-stone-800">{group.title}</h4>
            <span className="whitespace-nowrap text-sm font-semibold tabular-nums text-stone-800">{euro.format(group.total)}</span>
          </div>
          {group.rows.map((row) => (
            <div key={`${group.title}:${row.conto}:${row.side}`} className="flex items-start justify-between gap-4 border-t border-dotted border-stone-200 px-5 py-2 text-sm">
              <span className="text-stone-600">{row.conto}</span>
              <span className="whitespace-nowrap text-right tabular-nums text-stone-700">{euro.format(row.importo)}</span>
            </div>
          ))}
        </div>
      ))}
    </section>
  )
}

function ScalarIncomeStatement({ statement }: { statement: IncomeStatement }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead className="bg-stone-100 text-xs uppercase tracking-wide text-stone-600">
          <tr><th className="px-5 py-3 font-semibold">Voce</th><th className="px-5 py-3 text-right font-semibold">Esercizio</th></tr>
        </thead>
        {statement.sections.filter((section) => section.items.length > 0).map((section) => (
          <tbody key={section.code}>
            <tr className="border-y border-stone-300 bg-stone-100">
              <th className="px-5 py-2.5 text-left font-semibold text-stone-800" colSpan={2}>{section.code === '20' ? '20)' : `${section.code})`} {section.title}</th>
            </tr>
            {section.items.map((item) => (
              <Fragment key={`${section.code}:${item.code}`}>
                <tr className="bg-stone-50/70">
                  <th className="px-5 py-2 text-left text-xs font-semibold text-stone-700" colSpan={2}>
                    {item.code && <span className="mr-2 text-stone-500">{item.code}.</span>}{item.title}
                  </th>
                </tr>
                {item.rows.map((row) => (
                  <tr key={`${row.conto}:${row.side}`} className="border-b border-dotted border-stone-200 hover:bg-stone-50">
                    <td className="px-5 py-2 text-stone-700">{row.conto}</td>
                    <td className="whitespace-nowrap px-5 py-2 text-right tabular-nums text-stone-700">{euro.format(row.importo)}</td>
                  </tr>
                ))}
                <tr className="h-9 border-b border-stone-200 bg-stone-50/70 text-xs font-semibold text-stone-600">
                  <td className="px-5 py-2">Totale {item.code && `${item.code}. `}{item.title.toLowerCase()}</td>
                  <td className="px-5 py-2 text-right tabular-nums">{euro.format(item.total)}</td>
                </tr>
              </Fragment>
            ))}
            <tr className="border-b border-stone-200 bg-white font-semibold text-stone-800">
              <td className="px-5 py-2.5">Totale {section.code === '20' ? '20' : section.code}</td>
              <td className="px-5 py-2.5 text-right tabular-nums">{euro.format(section.total)}</td>
            </tr>
          </tbody>
        ))}
        <tfoot className="border-t-2 border-emerald-800 bg-emerald-50">
          <SummaryRows statement={statement} />
        </tfoot>
      </table>
    </div>
  )
}

function OpposedIncomeStatement({ statement }: { statement: IncomeStatement }) {
  return (
    <>
      <div className="grid lg:grid-cols-2">
        <IncomeStatementSide title="Componenti positivi" sections={statement.positiveSections} side="positive" />
        <IncomeStatementSide title="Componenti negativi" sections={statement.negativeSections} side="negative" />
      </div>
      <div className="border-t border-stone-200">
        <table className="w-full text-sm">
          <tbody><SummaryRows statement={statement} /></tbody>
        </table>
      </div>
    </>
  )
}

function IncomeStatementSide({ title, sections, side }: { title: string; sections: IncomeStatementSection[]; side: 'positive' | 'negative' }) {
  return (
    <section className={side === 'negative' ? 'border-t border-stone-200 lg:border-l lg:border-t-0' : ''}>
      <h3 className={`border-b border-stone-300 px-5 py-3 text-center text-xs font-bold uppercase tracking-wider ${side === 'positive' ? 'bg-emerald-50 text-emerald-950' : 'bg-orange-50 text-orange-950'}`}>{title}</h3>
      {sections.map((section) => (
        <div key={section.code}>
          <h4 className="border-b border-stone-200 bg-stone-100 px-4 py-2 text-xs font-semibold text-stone-800">{section.code === '20' ? '20)' : `${section.code})`} {section.title}</h4>
          {section.items.map((item) => (
            <div key={`${section.code}:${item.code}`} className="border-b border-stone-100">
              <p className="px-4 pb-1 pt-2 text-xs font-medium text-stone-500">{item.code && `${item.code}. `}{item.title}</p>
              {item.rows.map((row) => (
                <div key={`${row.conto}:${row.side}`} className="flex items-start justify-between gap-3 px-4 py-1.5 text-sm">
                  <span className="text-stone-700">{row.conto}</span>
                  <span className="whitespace-nowrap text-right tabular-nums text-stone-700">{euro.format(row.importo)}</span>
                </div>
              ))}
              <div className="flex justify-between gap-3 px-4 pb-2 pt-1 text-xs font-semibold text-stone-600">
                <span>Totale voce</span><span className="whitespace-nowrap tabular-nums">{euro.format(item.rows.reduce((sum, row) => sum + row.importo, 0))}</span>
              </div>
            </div>
          ))}
          <div className="flex justify-between gap-3 bg-stone-50 px-4 py-2 text-xs font-semibold text-stone-700">
            <span>Totale {section.code}</span><span className="whitespace-nowrap tabular-nums">{euro.format(Math.abs(section.total))}</span>
          </div>
        </div>
      ))}
    </section>
  )
}

function SummaryRows({ statement }: { statement: IncomeStatement }) {
  const rows = [
    { label: 'A) Valore della produzione', value: statement.productionValue, emphasis: false },
    { label: 'B) Costi della produzione', value: statement.productionCosts, emphasis: false },
    { label: 'Differenza tra valore e costi della produzione (A - B)', value: statement.operatingResult, emphasis: true },
    { label: 'C) Proventi e oneri finanziari', value: statement.financialResult, emphasis: false },
    { label: 'D) Rettifiche di valore di attività e passività finanziarie', value: statement.adjustmentsResult, emphasis: false },
    { label: 'Risultato prima delle imposte', value: statement.preTaxResult, emphasis: true },
    { label: '20) Imposte sul reddito dell’esercizio', value: statement.incomeTaxes, emphasis: false },
    { label: 'Utile (perdita) dell’esercizio', value: statement.netResult, emphasis: true },
  ]
  return (
    <>
      {rows.map((row) => (
        <tr key={row.label} className={row.emphasis ? 'border-t border-emerald-200 font-bold text-stone-900' : 'border-t border-stone-100 text-stone-700'}>
          <td className="px-5 py-2.5">{row.label}</td>
          <td className="whitespace-nowrap px-5 py-2.5 text-right tabular-nums">{euro.format(row.value)}</td>
        </tr>
      ))}
    </>
  )
}

function ScalarBalanceSheet({
  activitySections,
  liabilitySections,
  totalActivity,
  totalLiability,
  previousReady,
  year,
  previousYear,
}: {
  activitySections: BalanceSection[]
  liabilitySections: BalanceSection[]
  totalActivity: number
  totalLiability: number
  previousReady: boolean
  year: number
  previousYear: number
}) {
  const previousActivity = sumRows(activitySections.flatMap((section) => section.subsections.flatMap((subsection) => subsection.rows)), 'precedente')
  const previousLiability = sumRows(liabilitySections.flatMap((section) => section.subsections.flatMap((subsection) => subsection.rows)), 'precedente')
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-sm">
        <colgroup><col className="w-[50%]" /><col className="w-[25%]" /><col className="w-[25%]" /></colgroup>
        <thead className="border-b border-stone-200 bg-stone-100 text-[11px] uppercase tracking-wide text-stone-600">
          <tr>
            <th className="px-5 py-3 font-semibold">Voce</th>
            <th className="px-2 py-3 text-right font-semibold">{year}</th>
            <th className="px-3 py-3 text-right font-semibold">{previousYear}</th>
          </tr>
        </thead>
        <tbody>
          <BalanceSectionsRows title="Attività · Impieghi" sections={activitySections} side="activity" previousReady={previousReady} />
          <tr className="h-9 border-t border-stone-200 bg-amber-50 font-semibold text-stone-800">
            <td className="px-5 py-2.5">Totale attività</td>
            <td className="px-2 py-2.5 text-right tabular-nums">{balanceAmount(totalActivity)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{previousReady ? balanceAmount(previousActivity) : '—'}</td>
          </tr>
          <BalanceSectionsRows title="Passività · Fonti di finanziamento" sections={liabilitySections} side="liability" previousReady={previousReady} />
          <tr className="h-9 border-t border-stone-200 bg-sky-50 font-semibold text-stone-800">
            <td className="px-5 py-2.5">Totale passività</td>
            <td className="px-2 py-2.5 text-right tabular-nums">{balanceAmount(totalLiability)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{previousReady ? balanceAmount(previousLiability) : '—'}</td>
          </tr>
        </tbody>
      </table>
    </div>
  )
}

function BalanceSectionsRows({
  title,
  sections,
  side,
  previousReady,
}: {
  title: string
  sections: BalanceSection[]
  side: 'activity' | 'liability'
  previousReady: boolean
}) {
  const headingColor = side === 'activity' ? 'bg-amber-100' : 'bg-sky-100'
  return (
    <>
      <tr className={`h-9 ${headingColor}`}>
        <th colSpan={3} className="px-5 py-2 text-left text-xs font-bold uppercase tracking-wide text-stone-800">{title}</th>
      </tr>
      {sections.map((section) => (
        <Fragment key={section.code}>
          <tr className={`h-9 border-y border-stone-300 ${headingColor}`}>
            <th colSpan={3} className="px-5 py-2 text-left text-xs font-bold uppercase tracking-wide text-stone-700">{section.code} {section.title}</th>
          </tr>
          {section.subsections.map((subsection) => (
            <Fragment key={subsection.code}>
              {(subsection.code || subsection.title) && (
                <tr className="h-9 border-b border-stone-200 bg-stone-50">
                  <th colSpan={3} className="px-5 py-2 text-left text-xs font-semibold text-stone-700">
                    {subsection.code && <span className="mr-2 text-stone-500">{subsection.code}</span>}{subsection.title}
                  </th>
                </tr>
              )}
              {subsection.rows.map((row) => (
                <tr key={row.conto} className="h-9 border-b border-dotted border-stone-300">
                  <td className="break-words px-5 py-2 text-stone-700">{row.conto}</td>
                  <td className="px-2 py-2 text-right tabular-nums text-stone-800">{balanceAmount(row.corrente)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-stone-500">{previousReady ? balanceAmount(row.precedente) : '—'}</td>
                </tr>
              ))}
                  {shouldShowSubsectionTotals(section) && subsection.rows.length > 0 && subsection.title && (
                    <tr className="h-9 border-b border-stone-200 bg-stone-50/70 text-xs font-semibold text-stone-600">
                      <td className="px-5 py-2">Totale {subsection.title.toLowerCase()}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{balanceAmount(sumRows(subsection.rows, 'corrente'))}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{previousReady ? balanceAmount(sumRows(subsection.rows, 'precedente')) : '—'}</td>
                    </tr>
                  )}
            </Fragment>
          ))}
          {section.subsections.some((subsection) => subsection.rows.length > 0) && (
            <tr className="h-9 border-b border-stone-200 bg-stone-50/70 text-xs font-semibold text-stone-600">
              <td className="px-5 py-2">Totale {section.title.toLowerCase()}</td>
              <td className="px-2 py-2 text-right tabular-nums">{balanceAmount(sumRows(section.subsections.flatMap((subsection) => subsection.rows), 'corrente'))}</td>
              <td className="px-3 py-2 text-right tabular-nums">{previousReady ? balanceAmount(sumRows(section.subsections.flatMap((subsection) => subsection.rows), 'precedente')) : '—'}</td>
            </tr>
          )}
        </Fragment>
      ))}
    </>
  )
}

function createReportExportData(
  view: 'sp' | 'ce' | 'liquidita',
  year: number,
  data: {
    activitySections: BalanceSection[]
    liabilitySections: BalanceSection[]
    totalActivity: number
    totalLiability: number
    previousStatus: 'loading' | 'error' | 'ready'
    previousYear: number
    incomeStatement: IncomeStatement
    privateIncomeStatement: PrivateIncomeStatement
    isPrivateEntity: boolean
    cashFlow: CashFlowStatement
  },
): ReportExportData {
  if (view === 'sp') {
    const previousReady = data.previousStatus === 'ready'
    const headers = ['Voce', String(year), String(data.previousYear)]
    const rows: string[][] = []
    const addSide = (title: string, sections: BalanceSection[], side: 'activity' | 'liability') => {
      rows.push([title, '', ''])
      sections.forEach((section) => {
        rows.push([`${section.code} ${section.title}`, '', ''])
        section.subsections.forEach((subsection) => {
          if (subsection.code || subsection.title) rows.push([`${subsection.code} ${subsection.title}`.trim(), '', ''])
          subsection.rows.forEach((row) => rows.push([row.conto, balanceAmount(row.corrente), previousReady ? balanceAmount(row.precedente) : '—']))
          if (shouldShowSubsectionTotals(section) && subsection.rows.length > 0 && subsection.title) {
            rows.push([
              `Totale ${subsection.title.toLowerCase()}`,
              balanceAmount(sumRows(subsection.rows, 'corrente')),
              previousReady ? balanceAmount(sumRows(subsection.rows, 'precedente')) : '—',
            ])
          }
        })
        if (section.subsections.some((subsection) => subsection.rows.length > 0)) {
          const sectionRows = section.subsections.flatMap((subsection) => subsection.rows)
          rows.push([`Totale ${section.title.toLowerCase()}`, balanceAmount(sumRows(sectionRows, 'corrente')), previousReady ? balanceAmount(sumRows(sectionRows, 'precedente')) : '—'])
        }
      })
      const total = side === 'activity' ? data.totalActivity : data.totalLiability
      const previous = sections.flatMap((section) => section.subsections.flatMap((subsection) => subsection.rows))
      rows.push([`Totale ${title.toLowerCase()}`, balanceAmount(total), previousReady ? balanceAmount(sumRows(previous, 'precedente')) : '—'])
    }
    addSide('Attività', data.activitySections, 'activity')
    addSide('Passività', data.liabilitySections, 'liability')
    return { title: `Stato patrimoniale ${year}`, headers, rows }
  }
  if (view === 'ce') {
    if (data.isPrivateEntity) {
      const statement = data.privateIncomeStatement
      const rows: string[][] = []
      const addGroups = (title: string, groups: PrivateIncomeStatement['incomeGroups']) => {
        rows.push([title, ''])
        groups.forEach((group) => {
          rows.push([group.title, euro.format(group.total)])
          group.rows.forEach((row) => rows.push([row.conto, euro.format(row.importo)]))
        })
      }
      addGroups('Entrate', statement.incomeGroups)
      addGroups('Uscite', statement.expenseGroups)
      rows.push(
        ['Totale entrate', euro.format(statement.incomeTotal)],
        ['Totale uscite', euro.format(statement.expenseTotal)],
        ['Risultato dell’anno', euro.format(statement.result)],
      )
      return { title: `Riepilogo personale ${year}`, headers: ['Voce', 'Esercizio'], rows }
    }

    const statement = data.incomeStatement
    const rows: string[][] = []
    statement.sections.filter((section) => section.items.length > 0).forEach((section) => {
      rows.push([`${section.code}) ${section.title}`, ''])
      section.items.forEach((item) => {
        rows.push([`${item.code ? `${item.code}. ` : ''}${item.title}`, ''])
        item.rows.forEach((row) => rows.push([row.conto, euro.format(row.importo)]))
        rows.push([`Totale ${item.title.toLowerCase()}`, euro.format(item.total)])
      })
      rows.push([`Totale ${section.code}`, euro.format(section.total)])
    })
    rows.push(
      ['A) Valore della produzione', euro.format(statement.productionValue)],
      ['B) Costi della produzione', euro.format(statement.productionCosts)],
      ['Differenza tra valore e costi della produzione (A - B)', euro.format(statement.operatingResult)],
      ['C) Proventi e oneri finanziari', euro.format(statement.financialResult)],
      ['D) Rettifiche di valore di attività e passività finanziarie', euro.format(statement.adjustmentsResult)],
      ['Risultato prima delle imposte', euro.format(statement.preTaxResult)],
      ['20) Imposte sul reddito dell’esercizio', euro.format(statement.incomeTaxes)],
      ['Utile (perdita) dell’esercizio', euro.format(statement.netResult)],
    )
    return { title: `Conto economico ${year}`, headers: ['Voce', 'Esercizio'], rows }
  }
  const statement = data.cashFlow
  const rows = [
    ['A) Disponibilità monetaria iniziale', euro.format(statement.openingCash)],
    ...cashFlowSectionExportRows(statement.operating),
    ...cashFlowSectionExportRows(statement.investing),
    ...cashFlowSectionExportRows(statement.financing),
    ...(statement.unclassified !== 0 ? [['Flussi non classificati / raccordo liquidità', euro.format(statement.unclassified)]] : []),
    ['E) Flusso monetario netto del periodo', euro.format(statement.netChange)],
    ['F) Disponibilità monetaria finale', euro.format(statement.closingCash)],
  ]
  return { title: `Rendiconto finanziario ${year}`, headers: ['Voce', 'Esercizio'], rows }
}

function cashFlowSectionExportRows(section: CashFlowSection) {
  return [
    [`${section.code}) ${section.title}`, euro.format(section.total)],
    ...section.rows.map((row) => [row.label, euro.format(row.amount)]),
  ]
}

function BalanceSide({
  title,
  sections,
  total,
  previousTotal,
  year,
  previousYear,
  previousReady,
  side,
}: {
  title: string
  sections: BalanceSection[]
  total: number
  previousTotal: number | null
  year: number
  previousYear: number
  previousReady: boolean
  side: 'activity' | 'liability'
}) {
  const headingColor = side === 'activity' ? 'bg-amber-100' : 'bg-sky-100'
  return (
    <section className={`flex min-h-full flex-col ${side === 'liability' ? 'border-t border-stone-200 lg:border-l lg:border-t-0' : ''}`}>
      <header className={`border-b border-stone-300 px-4 py-3 sm:px-5 ${headingColor}`}>
        <div>
          <h3 className="text-center text-xs font-bold uppercase tracking-wider text-stone-900">{title}</h3>
        </div>
      </header>
      <div className="flex min-h-0 flex-1 flex-col overflow-x-auto">
        <table className="h-full w-full min-w-[500px] table-fixed text-sm">
          <colgroup><col className="w-[50%]" /><col className="w-[25%]" /><col className="w-[25%]" /></colgroup>
          <thead className="border-b border-stone-200 bg-white text-[11px] uppercase tracking-wide text-stone-500">
            <tr>
              <th className="px-4 py-2.5 text-left font-semibold sm:px-5">Voce</th>
              <th className="px-2 py-2.5 text-right font-semibold">{year}</th>
              <th className="px-3 py-2.5 text-right font-semibold">{previousYear}</th>
            </tr>
          </thead>
          {sections.map((section) => (
            <tbody key={section.code}>
              <tr className={`h-9 border-y border-stone-300 ${headingColor}`}>
                <th className="px-4 py-2 text-left text-xs font-bold uppercase tracking-wide text-stone-700 sm:px-5" colSpan={3}>
                  <span className="mr-2">{section.code}</span>{section.title}
                </th>
              </tr>
              {section.subsections.map((subsection) => (
                <Fragment key={subsection.code}>
                  {(subsection.code || subsection.title) && (
                    <tr className="h-9 border-b border-stone-200 bg-stone-50">
                      <th className="px-4 py-2 text-left text-xs font-semibold text-stone-700 sm:px-5" colSpan={3}>
                        {subsection.code && <span className="mr-2 text-stone-500">{subsection.code}</span>}{subsection.title}
                      </th>
                    </tr>
                  )}
                  {subsection.rows.map((row) => (
                    <tr key={row.conto} className="h-9 border-b border-dotted border-stone-300 hover:bg-stone-50">
                      <td className="break-words px-4 py-2 text-stone-700 sm:px-5">{row.conto}</td>
                      <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums text-stone-800">{balanceAmount(row.corrente)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-stone-500">{previousReady ? balanceAmount(row.precedente) : '—'}</td>
                    </tr>
                  ))}
                  {shouldShowSubsectionTotals(section) && subsection.rows.length > 0 && subsection.title && (
                    <tr className="h-9 border-b border-stone-200 bg-stone-50/70 text-xs font-semibold text-stone-600">
                      <td className="px-4 py-2 sm:px-5">Totale {subsection.title.toLowerCase()}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{balanceAmount(sumRows(subsection.rows, 'corrente'))}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{previousReady ? balanceAmount(sumRows(subsection.rows, 'precedente')) : '—'}</td>
                    </tr>
                  )}
                </Fragment>
              ))}
              {section.subsections.some((subsection) => subsection.rows.length > 0) && (
                <tr className="h-9 border-b border-stone-200 bg-stone-50/70 text-xs font-semibold text-stone-600">
                  <td className="px-4 py-2 sm:px-5">Totale {section.title.toLowerCase()}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{balanceAmount(sumRows(section.subsections.flatMap((subsection) => subsection.rows), 'corrente'))}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{previousReady ? balanceAmount(sumRows(section.subsections.flatMap((subsection) => subsection.rows), 'precedente')) : '—'}</td>
                </tr>
              )}
            </tbody>
          ))}
        </table>
      </div>
      <table className="w-full table-fixed border-t-2 border-orange-400 bg-orange-100 text-sm font-bold text-stone-900">
        <colgroup><col className="w-[50%]" /><col className="w-[25%]" /><col className="w-[25%]" /></colgroup>
        <tbody>
          <tr className="h-12">
            <td className="px-4 py-3 sm:px-5">Totale {side === 'activity' ? 'attività' : 'passività'}</td>
            <td className="px-2 py-3 text-right tabular-nums">{balanceAmount(total)}</td>
            <td className="px-3 py-3 text-right tabular-nums">{previousReady && previousTotal !== null ? balanceAmount(previousTotal) : '—'}</td>
          </tr>
        </tbody>
      </table>
    </section>
  )
}

function signedBalanceRows(assets: BalanceRow[], liabilities: BalanceRow[]): BalanceRow[] {
  return [
    ...assets,
    ...liabilities.map(({ conto, saldo }) => ({ conto, saldo: -saldo })),
  ]
}

function sumRows(rows: BalanceAccountRow[], key: 'corrente' | 'precedente') {
  const cents = rows.reduce((sum, row) => sum + Math.round((row[key] + Number.EPSILON) * 100), 0)
  return cents / 100
}