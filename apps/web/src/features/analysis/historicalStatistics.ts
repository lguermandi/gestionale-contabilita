import {
  buildAccountingReportsForYear,
  buildMonthlyIncomeSeries,
  calculateCashBalance,
  getBalanceAccountSide,
  isCashAccount,
  isEquityAccount,
  type AccountingReports,
  type LedgerTransaction,
} from '../../domain/accounting'
import { buildBalanceSheetSections, type BalanceRow } from '../reports/balanceSheet'
import { buildIncomeStatement } from '../reports/incomeStatement'

export interface HistoricalStatistics {
  year: number
  income: number
  expenses: number
  reimbursements: number
  result: number
  savingRate: number | null
  coreIncome: number
  coreResult: number
  coreSavingRate: number | null
  assets: number
  debts: number
  netWorth: number
  liquidity: number
}

export interface MonthlyExpenseStatistics {
  observedMonths: number
  averageMonthlyExpenses: number | null
  threeMonthAverage: number | null
  months: Array<{ month: number; expenses: number; rollingAverage: number }>
}

export interface ExpenseCategoryStatistics {
  category: string
  expenses: number
  weightPercent: number
  previousExpenses: number
  yearOverYearChange: number | null
}

export interface PrivateFinancialKpis {
  emergencyRunwayMonths: number | null
  netShortTermLiquidity: number | null
  quickLiquidityRatio: number | null
  receivablesToEquityPercent: number | null
  investmentsToEquityPercent: number | null
  maximumLiquidityDrawdown: number | null
  maximumLiquidityDrawdownPercent: number | null
}

export interface AccountingAlert {
  severity: 'warning' | 'critical'
  message: string
}

export interface DailyPositionStatistics {
  date: string
  assets: number
  debts: number
  netWorth: number
  liquidity: number
  cashAssets: number
  financialInvestments: number
  receivables: number
  fixedAssets: number
  liquidityDrawdown: number
  liquidityDrawdownRate: number | null
}

export function buildHistoricalStatistics(
  transactions: LedgerTransaction[],
  throughYear: number,
): HistoricalStatistics[] {
  const years = new Set<number>()
  transactions.forEach(({ data }) => {
    const transactionYear = Number(data.slice(0, 4))
    if (Number.isInteger(transactionYear) && transactionYear <= throughYear) years.add(transactionYear)
  })
  years.add(throughYear)

  return [...years].sort((left, right) => left - right).map((year) => {
    const reports = buildAccountingReportsForYear(transactions, year)
    const income = reports.contoEconomico.ricavi
    const expenses = reports.contoEconomico.costi
    const reimbursements = reports.contoEconomico.righe
      .filter(({ conto, ricavi }) => ricavi > 0 && isReimbursementAccount(conto))
      .reduce((total, account) => total + account.ricavi, 0)
    const coreIncome = Math.max(0, income - reimbursements)
    const coreResult = coreIncome - expenses
    const assets = reports.statoPatrimoniale.totaleAttivita
    const debts = reports.statoPatrimoniale.passivita
      .filter(({ conto }) => !isEquityAccount(conto))
      .reduce((total, account) => total + account.saldo, 0)
    const netWorth = reports.statoPatrimoniale.passivita
      .filter(({ conto }) => isEquityAccount(conto))
      .reduce((total, account) => total + account.saldo, 0)

    return {
      year,
      income,
      expenses,
      reimbursements,
      result: reports.contoEconomico.utile,
      savingRate: income > 0 ? reports.contoEconomico.utile / income * 100 : null,
      coreIncome,
      coreResult,
      coreSavingRate: coreIncome > 0 ? coreResult / coreIncome * 100 : null,
      assets,
      debts,
      netWorth,
      liquidity: reports.saldi
        .filter(({ conto }) => isCashAccount(conto))
        .reduce((total, account) => total + account.saldo, 0),
    }
  })
}

export function buildDailyPositionStatistics(
  transactions: LedgerTransaction[],
  throughYear: number,
): DailyPositionStatistics[] {
  const today = new Date()
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const endDate = throughYear < today.getFullYear() ? `${throughYear}-12-31` : todayKey
  const transactionsByDate = new Map<string, LedgerTransaction[]>()

  transactions.forEach((transaction) => {
    if (!isValidDateKey(transaction.data) || transaction.data > endDate) return
    const datedTransactions = transactionsByDate.get(transaction.data) ?? []
    datedTransactions.push(transaction)
    transactionsByDate.set(transaction.data, datedTransactions)
  })

  const dates = [...transactionsByDate.keys()].sort()
  const firstDate = dates[0]
  if (!firstDate || firstDate.slice(0, 4) > String(throughYear)) return []

  const balances = new Map<string, number>()
  const cashBalances = new Map<string, number>()
  const statistics: DailyPositionStatistics[] = []
  let peakLiquidity = Number.NEGATIVE_INFINITY
  const endTime = Date.parse(`${endDate}T00:00:00.000Z`)
  for (let time = Date.parse(`${firstDate}T00:00:00.000Z`); time <= endTime; time += 24 * 60 * 60 * 1000) {
    const date = new Date(time).toISOString().slice(0, 10)
    transactionsByDate.get(date)?.forEach((transaction) => {
      transaction.movimenti.forEach((movement) => {
        const accountName = movement.conto.trim()
        if (!accountName) return
        const debit = Math.round((movement.dare + Number.EPSILON) * 100)
        const credit = Math.round((movement.avere + Number.EPSILON) * 100)
        const net = debit - credit
        if (isCashAccount(accountName)) cashBalances.set(accountName, (cashBalances.get(accountName) ?? 0) + net)
        if (movement.gestione.trim() && !isEquityAccount(accountName)) return
        balances.set(accountName, (balances.get(accountName) ?? 0) + net)
      })
    })

    let assetsCents = 0
    let debtsCents = 0
    let liquidityCents = 0
    balances.forEach((balance, accountName) => {
      if (isEquityAccount(accountName)) return
      if (getBalanceAccountSide(accountName, balance / 100) === 'asset') assetsCents += balance
      else debtsCents -= balance
    })
    cashBalances.forEach((balance) => { liquidityCents += balance })

    const liquidity = liquidityCents / 100
    peakLiquidity = Math.max(peakLiquidity, liquidity)
    const liquidityDrawdown = Math.max(0, peakLiquidity - liquidity)
    const balanceSheet = buildBalanceSheetSections(
      [...balances.entries()].map(([conto, balance]) => ({ conto, saldo: balance / 100 })),
      [],
    )
    const activitySections = balanceSheet.activity
    const cashAssets = sumBalanceSubsection(activitySections, 'Attivo circolante', 'Disponibilità liquide')
    const receivables = sumBalanceSubsection(activitySections, 'Attivo circolante', 'Crediti')
    const financialInvestments = sumBalanceSubsection(activitySections, 'Immobilizzazioni', 'Immobilizzazioni finanziarie')
    const fixedAssets = sumBalanceSubsection(activitySections, 'Immobilizzazioni', 'Immobilizzazioni materiali')

    statistics.push({
      date,
      assets: assetsCents / 100,
      debts: debtsCents / 100,
      netWorth: (assetsCents - debtsCents) / 100,
      liquidity,
      cashAssets,
      financialInvestments,
      receivables,
      fixedAssets,
      liquidityDrawdown,
      liquidityDrawdownRate: peakLiquidity > 0 ? liquidityDrawdown / peakLiquidity * 100 : null,
    })
  }

  return statistics
}

export function buildMonthlyExpenseStatistics(
  transactions: LedgerTransaction[],
  year: number,
  throughMonth?: number,
): MonthlyExpenseStatistics {
  const currentYear = new Date().getFullYear()
  const observedMonths = Math.max(0, Math.min(12, Math.floor(
    throughMonth ?? (year < currentYear ? 12 : year === currentYear ? new Date().getMonth() + 1 : 0),
  )))
  const months = buildMonthlyIncomeSeries(transactions, year)
    .slice(0, observedMonths)
    .map(({ mese, costi }) => ({ month: mese, expenses: costi, rollingAverage: 0 }))

  months.forEach((month, index) => {
    const window = months.slice(Math.max(0, index - 2), index + 1)
    month.rollingAverage = roundCurrency(window.reduce((total, entry) => total + entry.expenses, 0) / window.length)
  })

  const averageMonthlyExpenses = observedMonths > 0
    ? roundCurrency(months.reduce((total, month) => total + month.expenses, 0) / observedMonths)
    : null
  return {
    observedMonths,
    averageMonthlyExpenses,
    threeMonthAverage: months.at(-1)?.rollingAverage ?? null,
    months,
  }
}

export function buildTopExpenseCategories(
  transactions: LedgerTransaction[],
  year: number,
  limit = 3,
): ExpenseCategoryStatistics[] {
  const currentReport = buildAccountingReportsForYear(transactions, year)
  const previousReport = buildAccountingReportsForYear(transactions, year - 1)
  const currentStatement = buildIncomeStatement(currentReport.contoEconomico.righe)
  const previousStatement = buildIncomeStatement(previousReport.contoEconomico.righe)
  const currentByCategory = categoryExpenseTotals(currentStatement)
  const previousByCategory = categoryExpenseTotals(previousStatement)
  const totalExpenses = currentReport.contoEconomico.costi

  return [...currentByCategory.entries()]
    .map(([category, expenses]) => {
      const previousExpenses = previousByCategory.get(category) ?? 0
      return {
        category,
        expenses,
        weightPercent: totalExpenses > 0 ? expenses / totalExpenses * 100 : 0,
        previousExpenses,
        yearOverYearChange: previousExpenses > 0 ? (expenses - previousExpenses) / previousExpenses * 100 : null,
      }
    })
    .sort((left, right) => right.expenses - left.expenses)
    .slice(0, Math.max(0, limit))
}

export function buildPrivateFinancialKpis(
  report: AccountingReports,
  monthlyExpenses: MonthlyExpenseStatistics,
  dailyStatistics: DailyPositionStatistics[],
): PrivateFinancialKpis {
  const sheet = buildBalanceSheetSections(
    signedBalanceRows(report.statoPatrimoniale.attivita, report.statoPatrimoniale.passivita),
    [],
  )
  const shortTermDebts = sumBalanceSubsection(sheet.liability, 'Debiti', 'Debiti a breve termine')
  const receivables = sumBalanceSubsection(sheet.activity, 'Attivo circolante', 'Crediti')
  const financialInvestments = sumBalanceSubsection(sheet.activity, 'Immobilizzazioni', 'Immobilizzazioni finanziarie')
  const fixedAssets = sumBalanceSubsection(sheet.activity, 'Immobilizzazioni', 'Immobilizzazioni materiali')
  const equity = report.statoPatrimoniale.passivita
    .filter(({ conto }) => isEquityAccount(conto))
    .reduce((total, account) => total + account.saldo, 0)
  const liquidity = calculateCashBalance(report)
  const averageMonthlyExpenses = monthlyExpenses.averageMonthlyExpenses
  const maximumDrawdown = dailyStatistics.reduce<DailyPositionStatistics | null>(
    (largest, day) => !largest || day.liquidityDrawdown > largest.liquidityDrawdown ? day : largest,
    null,
  )

  return {
    emergencyRunwayMonths: averageMonthlyExpenses !== null && averageMonthlyExpenses > 0 && liquidity >= 0
      ? liquidity / averageMonthlyExpenses
      : null,
    netShortTermLiquidity: report.saldi.length > 0 ? liquidity - shortTermDebts : null,
    quickLiquidityRatio: shortTermDebts > 0 ? liquidity / shortTermDebts : null,
    receivablesToEquityPercent: equity > 0 ? receivables / equity * 100 : null,
    investmentsToEquityPercent: equity > 0 ? (financialInvestments + fixedAssets) / equity * 100 : null,
    maximumLiquidityDrawdown: maximumDrawdown?.liquidityDrawdown ?? null,
    maximumLiquidityDrawdownPercent: maximumDrawdown?.liquidityDrawdownRate ?? null,
  }
}

export function buildAccountingAlerts(
  transactions: LedgerTransaction[],
  throughYear: number,
  historicalStatistics: HistoricalStatistics[],
): AccountingAlert[] {
  const report = buildAccountingReportsForYear(transactions, throughYear)
  const alerts: AccountingAlert[] = []
  const negativeCashAccounts = report.saldi.filter(({ conto, saldo }) => isCashAccount(conto) && saldo < 0)
  if (negativeCashAccounts.length > 0) {
    alerts.push({
      severity: 'critical',
      message: `Saldo negativo su ${negativeCashAccounts.map(({ conto }) => conto).join(', ')}.`,
    })
  }
  if (report.contoEconomico.utile < 0) {
    alerts.push({ severity: 'warning', message: 'Il risultato d’esercizio è negativo.' })
  }
  if (report.quadratura.registrazioniNonQuadrate.length > 0) {
    alerts.push({
      severity: 'critical',
      message: `${report.quadratura.registrazioniNonQuadrate.length} registrazioni non quadrate: verifica Dare e Avere.`,
    })
  }

  const receivableAccounts = report.statoPatrimoniale.attivita
    .filter(({ conto, saldo }) => /credit|client/i.test(conto) && saldo > 0)
  const cutoffDate = throughYear < new Date().getFullYear()
    ? `${throughYear}-12-31`
    : `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`
  const staleReceivables = receivableAccounts.filter(({ conto }) => {
    const lastMovement = transactions
      .filter((transaction) => transaction.data <= cutoffDate && transaction.movimenti.some((movement) => movement.conto.trim() === conto))
      .reduce((latest, transaction) => transaction.data > latest ? transaction.data : latest, '')
    return Boolean(lastMovement && dateDistanceInDays(lastMovement, cutoffDate) >= 90)
  })
  if (staleReceivables.length > 0) {
    alerts.push({
      severity: 'warning',
      message: `Crediti aperti senza movimenti da almeno 90 giorni: ${staleReceivables.map(({ conto }) => conto).join(', ')}.`,
    })
  }

  const latest = historicalStatistics.at(-1)
  const previous = historicalStatistics.at(-2)
  if (latest && previous) {
    if (previous.expenses > 0 && Math.abs(latest.expenses - previous.expenses) / previous.expenses >= 0.3) {
      alerts.push({ severity: 'warning', message: 'Le uscite variano di almeno il 30% rispetto all’esercizio precedente.' })
    }
    if (previous.income > 0 && Math.abs(latest.income - previous.income) / previous.income >= 0.3) {
      alerts.push({ severity: 'warning', message: 'Le entrate variano di almeno il 30% rispetto all’esercizio precedente.' })
    }
  }
  return alerts
}

function isValidDateKey(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function isReimbursementAccount(accountName: string) {
  return /rimbors|restituz|storno|nota\s+di\s+credito|note\s+di\s+credito|recupero\s+spes/i.test(accountName)
}

function categoryExpenseTotals(statement: ReturnType<typeof buildIncomeStatement>) {
  const totals = new Map<string, number>()
  statement.negativeSections.forEach((section) => section.items.forEach((item) => {
    totals.set(item.title, (totals.get(item.title) ?? 0) + item.total)
  }))
  return totals
}

function signedBalanceRows(
  assets: Array<{ conto: string; saldo: number }>,
  liabilities: Array<{ conto: string; saldo: number }>,
): BalanceRow[] {
  return [
    ...assets,
    ...liabilities.map(({ conto, saldo }) => ({ conto, saldo: -saldo })),
  ]
}

function sumBalanceSubsection(
  sections: ReturnType<typeof buildBalanceSheetSections>['activity'] | ReturnType<typeof buildBalanceSheetSections>['liability'],
  sectionTitle: string,
  subsectionTitle: string,
) {
  return sections.find((section) => section.title === sectionTitle)?.subsections
    .find((subsection) => subsection.title === subsectionTitle)?.rows
    .reduce((total, row) => total + row.corrente, 0) ?? 0
}

function roundCurrency(amount: number) {
  return Math.round((amount + Number.EPSILON) * 100) / 100
}

function dateDistanceInDays(from: string, to: string) {
  const fromTime = Date.parse(`${from}T00:00:00.000Z`)
  const toTime = Date.parse(`${to}T00:00:00.000Z`)
  if (Number.isNaN(fromTime) || Number.isNaN(toTime)) return 0
  return Math.floor((toTime - fromTime) / (24 * 60 * 60 * 1000))
}
