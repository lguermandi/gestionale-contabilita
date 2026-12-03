import { describe, expect, it } from 'vitest'
import { buildAccountingReportsForYear, buildMonthlyIncomeSeries, type LedgerTransaction } from '../../domain/accounting'
import { buildIncomeStatement } from '../reports/incomeStatement'
import {
  buildAccountingAlerts,
  buildDailyPositionStatistics,
  buildHistoricalStatistics,
  buildMonthlyExpenseStatistics,
  buildPrivateFinancialKpis,
  buildTopExpenseCategories,
  type DailyPositionStatistics,
} from './historicalStatistics'

const transactions: LedgerTransaction[] = [
  {
    id: 'income-2024',
    data: '2024-01-01',
    totale: 10000,
    movimenti: [
      { conto: 'Banca', descrizione: '', gestione: '', dare: 10000, avere: 0 },
      { conto: 'Entrate', descrizione: '', gestione: 'Personale', dare: 0, avere: 10000 },
    ],
  },
  {
    id: 'loan-2025',
    data: '2025-01-01',
    totale: 3000,
    movimenti: [
      { conto: 'Banca', descrizione: '', gestione: '', dare: 3000, avere: 0 },
      { conto: 'Debiti finanziari', descrizione: '', gestione: '', dare: 0, avere: 3000 },
    ],
  },
  {
    id: 'expense-2025',
    data: '2025-02-01',
    totale: 2000,
    movimenti: [
      { conto: 'Spese', descrizione: '', gestione: 'Personale', dare: 2000, avere: 0 },
      { conto: 'Banca', descrizione: '', gestione: '', dare: 0, avere: 2000 },
    ],
  },
]

describe('statistiche storiche', () => {
  it('calcola entrate, uscite, patrimonio netto e liquidità progressivi per anno', () => {
    expect(buildHistoricalStatistics(transactions, 2025)).toEqual([
      {
        year: 2024,
        income: 10000,
        expenses: 0,
        reimbursements: 0,
        result: 10000,
        savingRate: 100,
        coreIncome: 10000,
        coreResult: 10000,
        coreSavingRate: 100,
        assets: 10000,
        debts: 0,
        netWorth: 10000,
        liquidity: 10000,
      },
      {
        year: 2025,
        income: 0,
        expenses: 2000,
        reimbursements: 0,
        result: -2000,
        savingRate: null,
        coreIncome: 0,
        coreResult: -2000,
        coreSavingRate: null,
        assets: 11000,
        debts: 3000,
        netWorth: 8000,
        liquidity: 11000,
      },
    ])
  })

  it('limita i risultati all’anno richiesto e mostra l’esercizio vuoto selezionato', () => {
    expect(buildHistoricalStatistics(transactions, 2023)).toEqual([{
      year: 2023,
      income: 0,
      expenses: 0,
      reimbursements: 0,
      result: 0,
      savingRate: null,
      coreIncome: 0,
      coreResult: 0,
      coreSavingRate: null,
      assets: 0,
      debts: 0,
      netWorth: 0,
      liquidity: 0,
    }])
  })

  it('calcola i saldi patrimoniali e di liquidità ogni giorno riportando i saldi nei giorni senza movimenti', () => {
    const daily = buildDailyPositionStatistics(transactions, 2025)
    const byDate = new Map(daily.map((entry) => [entry.date, entry]))

    expect(byDate.get('2024-01-01')).toMatchObject({
      assets: 10000,
      debts: 0,
      netWorth: 10000,
      liquidity: 10000,
      cashAssets: 10000,
      liquidityDrawdown: 0,
      liquidityDrawdownRate: 0,
    })
    expect(byDate.get('2024-01-02')).toMatchObject({
      assets: 10000,
      debts: 0,
      netWorth: 10000,
      liquidity: 10000,
    })
    expect(byDate.get('2025-01-01')).toMatchObject({
      assets: 13000,
      debts: 3000,
      netWorth: 10000,
      liquidity: 13000,
    })
    expect(byDate.get('2025-02-01')).toMatchObject({
      assets: 11000,
      debts: 3000,
      netWorth: 8000,
      liquidity: 11000,
      cashAssets: 11000,
      liquidityDrawdown: 2000,
      liquidityDrawdownRate: 2000 / 13000 * 100,
    })
    expect(daily.at(-1)?.date).toBe('2025-12-31')
  })

  it('allinea il risultato annuale tra CE, motore contabile e analisi storica', () => {
    const report = buildAccountingReportsForYear(transactions, 2025)
    const statement = buildIncomeStatement(report.contoEconomico.righe)
    const historical = buildHistoricalStatistics(transactions, 2025).at(-1)
    const monthly = buildMonthlyIncomeSeries(transactions, 2025)
    const statementRows = statement.sections.flatMap((section) => section.items.flatMap((item) => item.rows))

    expect(statement.netResult).toBe(report.contoEconomico.utile)
    expect(statementRows.filter(({ side }) => side === 'positive').reduce((total, row) => total + row.importo, 0))
      .toBe(report.contoEconomico.ricavi)
    expect(statementRows.filter(({ side }) => side === 'negative').reduce((total, row) => total + row.importo, 0))
      .toBe(report.contoEconomico.costi)
    expect(historical).toMatchObject({
      income: monthly.reduce((total, month) => total + month.ricavi, 0),
      expenses: monthly.reduce((total, month) => total + month.costi, 0),
      result: statement.netResult,
      netWorth: report.statoPatrimoniale.passivita
        .filter(({ conto }) => /capitale|patrimonio netto|riserv|risultato d['’]?esercizio/i.test(conto))
        .reduce((total, account) => total + account.saldo, 0),
    })
  })

  it('esclude i rimborsi dai ricavi del Core Savings Rate senza alterare il tasso standard', () => {
    const withRefund: LedgerTransaction[] = [
      {
        id: 'income',
        data: '2025-01-01',
        totale: 10000,
        movimenti: [
          { conto: 'Banca', descrizione: '', gestione: '', dare: 10000, avere: 0 },
          { conto: 'Entrate', descrizione: '', gestione: 'Personale', dare: 0, avere: 10000 },
        ],
      },
      {
        id: 'refund',
        data: '2025-02-01',
        totale: 500,
        movimenti: [
          { conto: 'Banca', descrizione: '', gestione: '', dare: 500, avere: 0 },
          { conto: 'Rimborsi spese', descrizione: '', gestione: 'Personale', dare: 0, avere: 500 },
        ],
      },
      {
        id: 'expense',
        data: '2025-03-01',
        totale: 3000,
        movimenti: [
          { conto: 'Spese', descrizione: '', gestione: 'Personale', dare: 3000, avere: 0 },
          { conto: 'Banca', descrizione: '', gestione: '', dare: 0, avere: 3000 },
        ],
      },
    ]

    expect(buildHistoricalStatistics(withRefund, 2025)[0]).toMatchObject({
      income: 10500,
      expenses: 3000,
      reimbursements: 500,
      result: 7500,
      savingRate: 7500 / 10500 * 100,
      coreIncome: 10000,
      coreResult: 7000,
      coreSavingRate: 70,
    })
  })

  it('calcola media mensile e media mobile includendo i mesi senza spese', () => {
    const expenseTransactions: LedgerTransaction[] = [
      {
        id: 'expense-jan',
        data: '2025-01-10',
        totale: 100,
        movimenti: [
          { conto: 'Utenze', descrizione: '', gestione: 'Personale', dare: 100, avere: 0 },
          { conto: 'Banca', descrizione: '', gestione: '', dare: 0, avere: 100 },
        ],
      },
      {
        id: 'expense-feb',
        data: '2025-02-10',
        totale: 200,
        movimenti: [
          { conto: 'Utenze', descrizione: '', gestione: 'Personale', dare: 200, avere: 0 },
          { conto: 'Banca', descrizione: '', gestione: '', dare: 0, avere: 200 },
        ],
      },
    ]

    expect(buildMonthlyExpenseStatistics(expenseTransactions, 2025, 3)).toEqual({
      observedMonths: 3,
      averageMonthlyExpenses: 100,
      threeMonthAverage: 100,
      months: [
        { month: 1, expenses: 100, rollingAverage: 100 },
        { month: 2, expenses: 200, rollingAverage: 150 },
        { month: 3, expenses: 0, rollingAverage: 100 },
      ],
    })
    expect(buildMonthlyExpenseStatistics([], 2025, 0)).toMatchObject({
      observedMonths: 0,
      averageMonthlyExpenses: null,
      threeMonthAverage: null,
      months: [],
    })
  })

  it('confronta per categoria le uscite con l’esercizio precedente', () => {
    const categoryTransactions = [
      ...[100, 150].map((amount, index): LedgerTransaction => ({
        id: `utility-${index}`,
        data: `${2024 + index}-01-01`,
        totale: amount,
        movimenti: [
          { conto: 'Utenze telefoniche', descrizione: '', gestione: 'Personale', dare: amount, avere: 0 },
          { conto: 'Banca', descrizione: '', gestione: '', dare: 0, avere: amount },
        ],
      })),
    ]

    expect(buildTopExpenseCategories(categoryTransactions, 2025)).toEqual([
      { category: 'Servizi', expenses: 150, weightPercent: 100, previousExpenses: 100, yearOverYearChange: 50 },
    ])
    expect(buildTopExpenseCategories([], 2025)).toEqual([])
  })

  it('calcola i KPI privati con importi parziali e restituisce N/D quando non esiste un denominatore', () => {
    const report = buildAccountingReportsForYear([
      {
        id: 'opening-position',
        data: '2025-01-01',
        totale: 6750,
        movimenti: [
          { conto: 'Banca', descrizione: '', gestione: '', dare: 5000, avere: 0 },
          { conto: 'Crediti v/clienti', descrizione: '', gestione: '', dare: 250, avere: 0 },
          { conto: 'Altri beni', descrizione: '', gestione: '', dare: 1000, avere: 0 },
          { conto: 'ETF', descrizione: '', gestione: '', dare: 500, avere: 0 },
          { conto: 'Debiti v/fornitori', descrizione: '', gestione: '', dare: 0, avere: 1000 },
          { conto: 'Patrimonio netto', descrizione: '', gestione: '', dare: 0, avere: 5750 },
        ],
      },
    ], 2025)
    const daily: DailyPositionStatistics[] = [
      { date: '2025-01-01', assets: 6750, debts: 1000, netWorth: 5750, liquidity: 5000, cashAssets: 5000, financialInvestments: 500, receivables: 250, fixedAssets: 1000, liquidityDrawdown: 0, liquidityDrawdownRate: 0 },
      { date: '2025-02-01', assets: 5250, debts: 1000, netWorth: 4250, liquidity: 3500, cashAssets: 3500, financialInvestments: 500, receivables: 250, fixedAssets: 1000, liquidityDrawdown: 1500, liquidityDrawdownRate: 30 },
    ]
    const kpis = buildPrivateFinancialKpis(report, {
      observedMonths: 1,
      averageMonthlyExpenses: 1000,
      threeMonthAverage: 1000,
      months: [{ month: 1, expenses: 1000, rollingAverage: 1000 }],
    }, daily)

    expect(kpis).toMatchObject({
      emergencyRunwayMonths: 5,
      netShortTermLiquidity: 4000,
      quickLiquidityRatio: 5,
      receivablesToEquityPercent: 250 / 5750 * 100,
      investmentsToEquityPercent: 1500 / 5750 * 100,
      maximumLiquidityDrawdown: 1500,
      maximumLiquidityDrawdownPercent: 30,
    })
    expect(buildPrivateFinancialKpis(buildAccountingReportsForYear([], 2025), {
      observedMonths: 0,
      averageMonthlyExpenses: 0,
      threeMonthAverage: null,
      months: [],
    }, [])).toMatchObject({
      emergencyRunwayMonths: null,
      netShortTermLiquidity: null,
      quickLiquidityRatio: null,
      receivablesToEquityPercent: null,
      investmentsToEquityPercent: null,
      maximumLiquidityDrawdown: null,
      maximumLiquidityDrawdownPercent: null,
    })
  })

  it('genera avvisi per cassa negativa, perdita e registrazioni non quadrate', () => {
    const invalidTransactions: LedgerTransaction[] = [{
      id: 'unbalanced-loss',
      data: '2025-01-01',
      totale: 100,
      movimenti: [
        { conto: 'Banca', descrizione: '', gestione: '', dare: 0, avere: 100 },
        { conto: 'Spese', descrizione: '', gestione: 'Personale', dare: 150, avere: 0 },
      ],
    }]
    const history = buildHistoricalStatistics(invalidTransactions, 2025)
    const alerts = buildAccountingAlerts(invalidTransactions, 2025, history)

    expect(alerts.map(({ message }) => message)).toEqual(expect.arrayContaining([
      expect.stringContaining('Saldo negativo su Banca'),
      expect.stringContaining('risultato d’esercizio è negativo'),
      expect.stringContaining('registrazioni non quadrate'),
    ]))
  })

  it('segnala i crediti aperti fermi da almeno 90 giorni e non genera avvisi senza movimenti', () => {
    const agedReceivable: LedgerTransaction[] = [{
      id: 'old-receivable',
      data: '2024-01-01',
      totale: 800,
      movimenti: [
        { conto: 'Crediti v/clienti', descrizione: '', gestione: '', dare: 800, avere: 0 },
        { conto: 'Capitale sociale', descrizione: '', gestione: '', dare: 0, avere: 800 },
      ],
    }]
    const history = buildHistoricalStatistics(agedReceivable, 2025)
    const staleAlerts = buildAccountingAlerts(agedReceivable, 2025, history)

    expect(staleAlerts).toContainEqual(expect.objectContaining({
      severity: 'warning',
      message: expect.stringContaining('Crediti aperti senza movimenti da almeno 90 giorni'),
    }))
    expect(buildAccountingAlerts([], 2025, buildHistoricalStatistics([], 2025))).toEqual([])
  })
})
