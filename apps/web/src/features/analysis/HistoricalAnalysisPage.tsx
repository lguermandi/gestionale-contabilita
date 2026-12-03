import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { buildAccountingReportsForYear } from '../../domain/accounting'
import { useEntityStore } from '../../stores/entityStore'
import { useGasSessionStore } from '../../stores/gasSessionStore'
import { useLedgerStore } from '../../stores/ledgerStore'
import {
  buildAccountingAlerts,
  buildDailyPositionStatistics,
  buildHistoricalStatistics,
  buildMonthlyExpenseStatistics,
  buildPrivateFinancialKpis,
  buildTopExpenseCategories,
} from './historicalStatistics'

const euro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })
const euroPrecise = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' })
const number = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 1 })
const dayLabel = new Intl.DateTimeFormat('it-IT', { day: '2-digit', month: 'short', year: 'numeric' })
const monthLabel = new Intl.DateTimeFormat('it-IT', { month: 'short', year: '2-digit' })
const sections = [
  { id: 'analysis', label: 'Analisi' },
  { id: 'charts', label: 'Grafici' },
  { id: 'kpis', label: 'KPI' },
] as const
type HistoricalSection = (typeof sections)[number]['id']

function formatDayLabel(date: string, formatter: Intl.DateTimeFormat) {
  return formatter.format(new Date(`${date}T00:00:00`))
}

function formatPercent(value: number | null, digits = 1) {
  return value === null || !Number.isFinite(value) ? 'N/D' : `${new Intl.NumberFormat('it-IT', { maximumFractionDigits: digits }).format(value)}%`
}

function Metric({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <article className="border border-stone-200 bg-white px-5 py-5 shadow-sm">
      <p className="text-sm font-medium text-stone-600">{label}</p>
      <p className="mt-3 text-2xl font-semibold tabular-nums tracking-tight text-stone-950">{value}</p>
      <p className="mt-2 text-xs leading-5 text-stone-500">{note}</p>
    </article>
  )
}

function ChartPanel({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section className="min-w-0 border border-stone-200 bg-white p-5 md:p-6">
      <div className="mb-4">
        <h2 className="text-lg font-semibold text-stone-950">{title}</h2>
        <p className="mt-1 text-sm text-stone-500">{description}</p>
      </div>
      <div className="h-72 w-full">{children}</div>
    </section>
  )
}

export function HistoricalAnalysisPage() {
  const year = useLedgerStore((state) => state.selectedYear)
  const transactions = useLedgerStore((state) => state.transactions)
  const historyTransactions = useLedgerStore((state) => state.historyTransactions)
  const historyLoading = useLedgerStore((state) => state.historyLoading)
  const historyError = useLedgerStore((state) => state.historyError)
  const loading = useLedgerStore((state) => state.loading)
  const error = useLedgerStore((state) => state.error)
  const token = useGasSessionStore((state) => state.token)
  const activeEntity = useEntityStore((state) => state.entities.find((entity) => entity.id === state.activeEntityId))
  const [activeSection, setActiveSection] = useState<HistoricalSection>('analysis')
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const allTransactions = useMemo(() => [...historyTransactions, ...transactions], [historyTransactions, transactions])
  const statistics = useMemo(
    () => buildHistoricalStatistics(allTransactions, year),
    [allTransactions, year],
  )
  const dailyStatistics = useMemo(
    () => buildDailyPositionStatistics(allTransactions, year),
    [allTransactions, year],
  )
  const report = useMemo(
    () => buildAccountingReportsForYear(allTransactions, year),
    [allTransactions, year],
  )
  const monthlyExpenses = useMemo(
    () => buildMonthlyExpenseStatistics(allTransactions, year),
    [allTransactions, year],
  )
  const expenseCategories = useMemo(
    () => buildTopExpenseCategories(allTransactions, year),
    [allTransactions, year],
  )
  const alerts = useMemo(
    () => buildAccountingAlerts(allTransactions, year, statistics),
    [allTransactions, statistics, year],
  )
  const kpis = useMemo(
    () => buildPrivateFinancialKpis(report, monthlyExpenses, dailyStatistics),
    [dailyStatistics, monthlyExpenses, report],
  )
  const latest = statistics.at(-1)
  const isPrivateEntity = !activeEntity || activeEntity.tipologia === 'Privato'

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    let nextIndex: number | undefined
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % sections.length
    if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + sections.length) % sections.length
    if (event.key === 'Home') nextIndex = 0
    if (event.key === 'End') nextIndex = sections.length - 1
    if (nextIndex === undefined) return
    event.preventDefault()
    setActiveSection(sections[nextIndex].id)
    tabRefs.current[nextIndex]?.focus()
  }

  return (
    <section className="mx-auto w-full max-w-7xl px-5 py-8 md:px-8">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4 border-b border-stone-200 pb-5">
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-emerald-800">Andamento nel tempo · {year}</p>
          <h1 className="text-3xl font-semibold tracking-tight text-stone-950">Analisi storiche</h1>
          <p className="mt-2 text-sm text-stone-600">Confronta entrate, uscite, patrimonio e liquidità degli esercizi registrati.</p>
        </div>
        {(loading || historyLoading) && <span className="text-sm text-stone-500">Aggiornamento dati…</span>}
      </div>

      <div className="mb-6 flex border-b border-stone-300" role="tablist" aria-label="Sezioni dell’analisi storica">
        {sections.map((section, index) => (
          <button
            key={section.id}
            ref={(element) => { tabRefs.current[index] = element }}
            id={`historical-tab-${section.id}`}
            type="button"
            role="tab"
            aria-selected={activeSection === section.id}
            aria-controls={`historical-panel-${section.id}`}
            tabIndex={activeSection === section.id ? 0 : -1}
            className={`min-h-12 border-b-2 px-5 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800 ${activeSection === section.id ? 'border-emerald-800 text-emerald-900' : 'border-transparent text-stone-500 hover:text-stone-800'}`}
            onClick={() => setActiveSection(section.id)}
            onKeyDown={(event) => handleTabKeyDown(event, index)}
          >
            {section.label}
          </button>
        ))}
      </div>

      {error && <p className="mb-5 border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">{error}</p>}
      {historyError && <p className="mb-5 border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status">Storico incompleto: {historyError}</p>}
      {!token && <p className="mb-5 border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Accedi a GAS dalla barra superiore per caricare lo storico completo.</p>}

      <section id="historical-panel-analysis" role="tabpanel" aria-labelledby="historical-tab-analysis" hidden={activeSection !== 'analysis'} tabIndex={0}>
        {activeSection === 'analysis' && (latest ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
              <Metric label="Entrate" value={euroPrecise.format(latest.income)} note={`Esercizio ${latest.year}`} />
              <Metric label="Uscite" value={euroPrecise.format(latest.expenses)} note={`Esercizio ${latest.year}`} />
              <Metric label="Risparmio netto" value={euroPrecise.format(latest.result)} note="Entrate meno uscite secondo il Conto Economico" />
              <Metric label="Tasso standard" value={formatPercent(latest.savingRate)} note="Risparmio netto / entrate totali" />
              <Metric label="Core Savings Rate" value={formatPercent(latest.coreSavingRate)} note={`${euroPrecise.format(latest.reimbursements)} di rimborsi esclusi dalle entrate`} />
            </div>

            <div className="mt-6 grid gap-6 xl:grid-cols-2">
              <section className="border border-stone-200 bg-white p-5 md:p-6">
                <h2 className="text-lg font-semibold text-stone-950">Sintesi e confronto</h2>
                <p className="mt-1 text-sm text-stone-500">Uscite medie mensili e indicatori rispetto all’esercizio precedente.</p>
                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <Metric label="Burn rate medio" value={monthlyExpenses.threeMonthAverage === null ? 'N/D' : euroPrecise.format(monthlyExpenses.threeMonthAverage)} note="Media delle uscite degli ultimi tre mesi osservati" />
                  <Metric label="Media mensile dell’esercizio" value={monthlyExpenses.averageMonthlyExpenses === null ? 'N/D' : euroPrecise.format(monthlyExpenses.averageMonthlyExpenses)} note={`${monthlyExpenses.observedMonths} mesi considerati, inclusi quelli senza movimenti`} />
                  <Metric label="Patrimonio netto" value={euroPrecise.format(latest.netWorth)} note={`Esercizio ${latest.year}`} />
                  <Metric label="Variazione uscite YoY" value={formatPercent(yoyChange(latest.expenses, statistics.at(-2)?.expenses))} note="Variazione percentuale rispetto all’esercizio precedente" />
                </div>
              </section>

              <section className="border border-stone-200 bg-white p-5 md:p-6">
                <h2 className="text-lg font-semibold text-stone-950">Incidenza categorie di spesa</h2>
                <p className="mt-1 text-sm text-stone-500">Classificazione condivisa con il Conto Economico; confronto anno su anno.</p>
                {expenseCategories.length > 0 ? (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-stone-200 text-xs uppercase tracking-wide text-stone-500">
                        <tr><th className="py-2 pr-3 font-medium">Categoria</th><th className="py-2 pr-3 text-right font-medium">Uscite</th><th className="py-2 pr-3 text-right font-medium">Incidenza</th><th className="py-2 text-right font-medium">Var. YoY</th></tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {expenseCategories.map((category) => (
                          <tr key={category.category}>
                            <th scope="row" className="py-3 pr-3 font-medium text-stone-800">{category.category}</th>
                            <td className="py-3 pr-3 text-right tabular-nums">{euroPrecise.format(category.expenses)}</td>
                            <td className="py-3 pr-3 text-right tabular-nums">{formatPercent(category.weightPercent)}</td>
                            <td className={`py-3 text-right tabular-nums ${category.yearOverYearChange !== null && category.yearOverYearChange > 0 ? 'text-rose-700' : 'text-stone-600'}`}>{formatPercent(category.yearOverYearChange)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <p className="mt-4 text-sm text-stone-500">Nessuna uscita categorizzata nell’esercizio selezionato.</p>}
              </section>
            </div>

            <section className="mt-6 border border-stone-200 bg-white p-5 md:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-stone-950">Igiene contabile e avvisi</h2>
                  <p className="mt-1 text-sm text-stone-500">Controlli sui saldi, sulla quadratura e sulle variazioni rilevanti.</p>
                </div>
                <span className="text-xs text-stone-500">Soglia anomalie: ±30% · crediti fermi: 90 giorni</span>
              </div>
              {alerts.length > 0 ? (
                <ul className="mt-4 grid gap-3">
                  {alerts.map((alert) => (
                    <li key={alert.message} className={`border px-4 py-3 text-sm ${alert.severity === 'critical' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-amber-200 bg-amber-50 text-amber-900'}`} role="status">
                      {alert.message}
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-4 border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">Nessuna anomalia rilevata nei controlli disponibili.</p>}
              {report.quadratura.differenza !== 0 && (
                <p className="mt-3 text-xs text-stone-500">Differenza complessiva Dare − Avere: {euroPrecise.format(report.quadratura.differenza)}.</p>
              )}
            </section>
            <p className="mt-4 text-xs leading-5 text-stone-500">Il Core Savings Rate esclude dai ricavi i conti riconosciuti come rimborsi, storni o recuperi; la classificazione dipende dalla denominazione dei conti.</p>
          </>
        ) : <EmptyState loading={loading || historyLoading} />)}
      </section>

      <section id="historical-panel-charts" role="tabpanel" aria-labelledby="historical-tab-charts" hidden={activeSection !== 'charts'} tabIndex={0}>
        {activeSection === 'charts' && (latest ? (
          <>
            <div className="grid gap-6 xl:grid-cols-2">
              <ChartPanel title="Entrate e uscite" description="Confronto degli importi registrati in ogni esercizio">
                <div className="h-full w-full" role="img" aria-label="Grafico storico delle entrate e delle uscite">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={statistics} margin={{ top: 8, right: 12, bottom: 0, left: 8 }}>
                      <CartesianGrid stroke="#e7e5e4" vertical={false} />
                      <XAxis dataKey="year" tickLine={false} axisLine={false} />
                      <YAxis tickFormatter={(value: number) => euro.format(value)} tickLine={false} axisLine={false} width={90} />
                      <Tooltip formatter={(value) => euroPrecise.format(Number(value))} />
                      <Legend verticalAlign="top" height={36} />
                      <Bar dataKey="income" name="Entrate" fill="#059669" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="expenses" name="Uscite" fill="#e87962" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartPanel>

              <ChartPanel title="Risparmio per esercizio" description="Differenza tra entrate e uscite e relativo tasso di risparmio">
                <div className="h-full w-full" role="img" aria-label="Grafico storico del risparmio netto e del tasso di risparmio">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={statistics} margin={{ top: 8, right: 12, bottom: 0, left: 8 }}>
                      <CartesianGrid stroke="#e7e5e4" vertical={false} />
                      <XAxis dataKey="year" tickLine={false} axisLine={false} />
                      <YAxis yAxisId="amount" tickFormatter={(value: number) => euro.format(value)} tickLine={false} axisLine={false} width={90} />
                      <YAxis yAxisId="rate" orientation="right" tickFormatter={(value: number) => `${value}%`} tickLine={false} axisLine={false} width={48} />
                      <Tooltip formatter={(value, name) => [name === 'Tasso di risparmio' ? formatPercent(Number(value)) : euroPrecise.format(Number(value)), name]} />
                      <Legend verticalAlign="top" height={36} />
                      <Bar yAxisId="amount" dataKey="result" name="Risparmio netto" fill="#0ea5e9" radius={[3, 3, 0, 0]} />
                      <Line yAxisId="rate" type="monotone" dataKey="savingRate" name="Tasso di risparmio" stroke="#7c3aed" strokeWidth={2.5} connectNulls dot={{ r: 3 }} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </ChartPanel>

              <ChartPanel title="Evoluzione giornaliera del patrimonio" description="Saldi di fine giornata, riportati anche nei giorni senza movimenti">
                <div className="h-full w-full" role="img" aria-label="Grafico storico dell’evoluzione patrimoniale">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={dailyStatistics} margin={{ top: 8, right: 12, bottom: 0, left: 8 }}>
                      <CartesianGrid stroke="#e7e5e4" vertical={false} />
                      <XAxis dataKey="date" tickFormatter={(date: string) => formatDayLabel(date, monthLabel)} interval="preserveStartEnd" minTickGap={36} tickLine={false} axisLine={false} />
                      <YAxis tickFormatter={(value: number) => euro.format(value)} tickLine={false} axisLine={false} width={90} />
                      <Tooltip labelFormatter={(date) => formatDayLabel(String(date), dayLabel)} formatter={(value) => euroPrecise.format(Number(value))} />
                      <Legend verticalAlign="top" height={36} />
                      <Line type="stepAfter" dataKey="assets" name="Attività" stroke="#059669" strokeWidth={2.5} dot={false} activeDot={{ r: 4 }} />
                      <Line type="stepAfter" dataKey="debts" name="Debiti" stroke="#e87962" strokeWidth={2.5} dot={false} activeDot={{ r: 4 }} />
                      <Line type="stepAfter" dataKey="netWorth" name="Patrimonio netto" stroke="#5965e8" strokeWidth={2.5} dot={false} activeDot={{ r: 4 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </ChartPanel>

              <ChartPanel title="Liquidità giorno per giorno" description="Saldo di cassa e banca a fine giornata, con riporto nei giorni senza movimenti">
                <div className="h-full w-full" role="img" aria-label="Grafico storico della liquidità">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={dailyStatistics} margin={{ top: 8, right: 12, bottom: 0, left: 8 }}>
                      <CartesianGrid stroke="#e7e5e4" vertical={false} />
                      <XAxis dataKey="date" tickFormatter={(date: string) => formatDayLabel(date, monthLabel)} interval="preserveStartEnd" minTickGap={36} tickLine={false} axisLine={false} />
                      <YAxis tickFormatter={(value: number) => euro.format(value)} tickLine={false} axisLine={false} width={90} />
                      <Tooltip labelFormatter={(date) => formatDayLabel(String(date), dayLabel)} formatter={(value) => euroPrecise.format(Number(value))} />
                      <Line type="stepAfter" dataKey="liquidity" name="Liquidità" stroke="#f97316" strokeWidth={2.5} dot={false} activeDot={{ r: 4 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </ChartPanel>

              <ChartPanel title="Composizione dell’Attivo" description="Evoluzione delle principali componenti patrimoniali">
                <div className="h-full w-full" role="img" aria-label="Grafico della composizione giornaliera dell'attivo">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={dailyStatistics} margin={{ top: 8, right: 12, bottom: 0, left: 8 }}>
                      <CartesianGrid stroke="#e7e5e4" vertical={false} />
                      <XAxis dataKey="date" tickFormatter={(date: string) => formatDayLabel(date, monthLabel)} interval="preserveStartEnd" minTickGap={36} tickLine={false} axisLine={false} />
                      <YAxis tickFormatter={(value: number) => euro.format(value)} tickLine={false} axisLine={false} width={90} />
                      <Tooltip labelFormatter={(date) => formatDayLabel(String(date), dayLabel)} formatter={(value) => euroPrecise.format(Number(value))} />
                      <Legend verticalAlign="top" height={36} />
                      <Area type="stepAfter" stackId="asset" dataKey="cashAssets" name="Liquidità" stroke="#059669" fill="#059669" fillOpacity={0.45} />
                      <Area type="stepAfter" stackId="asset" dataKey="financialInvestments" name="Investimenti finanziari" stroke="#6366f1" fill="#6366f1" fillOpacity={0.4} />
                      <Area type="stepAfter" stackId="asset" dataKey="receivables" name="Crediti" stroke="#0ea5e9" fill="#0ea5e9" fillOpacity={0.4} />
                      <Area type="stepAfter" stackId="asset" dataKey="fixedAssets" name="Beni / immobilizzazioni" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.4} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </ChartPanel>

              <ChartPanel title="Drawdown della liquidità" description="Distanza dal massimo storico raggiunto nel periodo osservato">
                <div className="h-full w-full" role="img" aria-label="Grafico del drawdown della liquidità">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={dailyStatistics} margin={{ top: 8, right: 12, bottom: 0, left: 8 }}>
                      <CartesianGrid stroke="#e7e5e4" vertical={false} />
                      <XAxis dataKey="date" tickFormatter={(date: string) => formatDayLabel(date, monthLabel)} interval="preserveStartEnd" minTickGap={36} tickLine={false} axisLine={false} />
                      <YAxis yAxisId="amount" tickFormatter={(value: number) => euro.format(value)} tickLine={false} axisLine={false} width={90} />
                      <YAxis yAxisId="rate" orientation="right" tickFormatter={(value: number) => `${value}%`} tickLine={false} axisLine={false} width={48} />
                      <Tooltip labelFormatter={(date) => formatDayLabel(String(date), dayLabel)} formatter={(value, name) => [name === 'Drawdown %' ? formatPercent(Number(value)) : euroPrecise.format(Number(value)), name]} />
                      <Legend verticalAlign="top" height={36} />
                      <Area yAxisId="amount" type="stepAfter" dataKey="liquidityDrawdown" name="Drawdown" stroke="#e87962" fill="#e87962" fillOpacity={0.25} />
                      <Line yAxisId="rate" type="monotone" dataKey="liquidityDrawdownRate" name="Drawdown %" stroke="#7c3aed" strokeWidth={2} dot={false} connectNulls />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </ChartPanel>
            </div>
            <p className="mt-4 text-xs leading-5 text-stone-500">I grafici patrimoniali mostrano i saldi a fine giornata, riportati anche quando non ci sono movimenti. La classificazione delle componenti dell’Attivo segue le regole dello Stato Patrimoniale.</p>
          </>
        ) : <EmptyState loading={loading || historyLoading} />)}
      </section>

      <section id="historical-panel-kpis" role="tabpanel" aria-labelledby="historical-tab-kpis" hidden={activeSection !== 'kpis'} tabIndex={0}>
        {activeSection === 'kpis' && (isPrivateEntity ? (
          <>
            <div className="mb-5">
              <h2 className="text-xl font-semibold text-stone-950">Indicatori finanziari · Privato</h2>
              <p className="mt-1 text-sm text-stone-500">Valori calcolati sui saldi disponibili e sull’esercizio {year}.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <Metric label="Runway di emergenza" value={kpis.emergencyRunwayMonths === null ? 'N/D' : `${number.format(kpis.emergencyRunwayMonths)} mesi`} note={monthlyExpenses.averageMonthlyExpenses === null || monthlyExpenses.averageMonthlyExpenses === 0 ? 'Non calcolabile: uscite medie mensili assenti o pari a zero' : 'Liquidità disponibile / uscite medie mensili dell’esercizio'} />
              <Metric label="Liquidità netta a breve" value={kpis.netShortTermLiquidity === null ? 'N/D' : euroPrecise.format(kpis.netShortTermLiquidity)} note="Disponibilità liquide meno debiti a breve termine" />
              <Metric label="Quick / cash liquidity ratio" value={kpis.quickLiquidityRatio === null ? 'N/D' : `${number.format(kpis.quickLiquidityRatio)}×`} note="Liquidità / debiti a breve; i crediti non sono inclusi perché non hanno scadenze modellate" />
              <Metric label="Crediti / Patrimonio netto" value={formatPercent(kpis.receivablesToEquityPercent)} note="N/D se il Patrimonio netto è nullo o negativo" />
              <Metric label="Investimenti / Patrimonio netto" value={formatPercent(kpis.investmentsToEquityPercent)} note="Immobilizzazioni materiali e finanziarie / Patrimonio netto" />
              <Metric label="Drawdown massimo della liquidità" value={kpis.maximumLiquidityDrawdown === null ? 'N/D' : euroPrecise.format(kpis.maximumLiquidityDrawdown)} note={`Riduzione massima dal picco: ${formatPercent(kpis.maximumLiquidityDrawdownPercent)}`} />
            </div>
            {!latest && <p className="mt-5 text-sm text-stone-500">I dati dello storico non sono ancora disponibili.</p>}
          </>
        ) : (
          <div className="border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900" role="status">
            Gli indicatori avanzati di questa sezione sono disponibili per il profilo Privato.
          </div>
        ))}
      </section>

      {!latest && (loading || historyLoading) && activeSection !== 'analysis' && activeSection !== 'charts' && (
        <p className="sr-only" role="status">Caricamento dello storico…</p>
      )}
    </section>
  )
}

function EmptyState({ loading }: { loading: boolean }) {
  return (
    <div className="grid min-h-64 place-items-center border border-dashed border-stone-300 bg-white px-6 text-center text-sm text-stone-500">
      {loading ? 'Caricamento dello storico…' : 'Non ci sono ancora dati storici da visualizzare.'}
    </div>
  )
}

function yoyChange(current: number, previous: number | undefined) {
  return previous !== undefined && previous > 0 ? (current - previous) / previous * 100 : null
}
