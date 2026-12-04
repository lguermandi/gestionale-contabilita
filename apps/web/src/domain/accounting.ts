import type { IssuedInvoice } from './invoicing'
import type { PayslipResult, WorkerProfile } from './payroll'

export interface LedgerMovement {
  conto: string
  descrizione: string
  gestione: string
  dare: number
  avere: number
}

export interface LedgerTransaction {
  id: string
  data: string
  totale: number
  movimenti: LedgerMovement[]
  relatedDocumentType?: 'invoice' | 'expense' | 'credit-note'
  relatedDocumentId?: string
}

export interface AccountBalance {
  conto: string
  totale_dare: number
  totale_avere: number
  saldo: number
}

export interface MonthlyIncomeLine {
  conto: string
  gestione: string
  ricavi: number
  costi: number
  saldo: number
}

export interface AccountingReports {
  quadratura: {
    dare: number
    avere: number
    differenza: number
    registrazioniNonQuadrate: Array<{ id: string; data: string; differenza: number }>
  }
  saldi: AccountBalance[]
  contoEconomico: {
    righe: MonthlyIncomeLine[]
    ricavi: number
    costi: number
    utile: number
  }
  statoPatrimoniale: {
    attivita: AccountBalance[]
    passivita: Array<{ conto: string; saldo: number }>
    totaleAttivita: number
    totalePassivita: number
  }
  liquidita: Array<{ data: string; saldo: number; variazione: number }>
  conti: string[]
  gestioni: string[]
}

export interface MonthlyIncome {
  mese: number
  ricavi: number
  costi: number
}

export interface BalanceOpening {
  conto: string
  saldo: number
}

export function buildInvoiceAccountingPosting(invoice: IssuedInvoice): LedgerMovement[] {
  const { totali, conti, numero, cliente } = invoice
  const reverseCharge = ['TD16', 'TD17', 'TD18', 'TD19'].includes(invoice.documentType)
  const description = `${reverseCharge ? 'Autofattura' : invoice.documentType === 'TD04' ? 'Nota di credito' : 'Fattura'} ${numero} - ${cliente.ragioneSociale}`.slice(0, 200)

  if (reverseCharge) {
    const flat = (invoice.regimeFiscale ?? 'RF01') === 'RF19'
    const costByAccount = new Map<string, number>()
    invoice.linee.forEach((line) => {
      const account = line.costAccount || invoice.costAccount || conti.costi || 'Costi per acquisti'
      const amount = toCents(line.quantita * line.prezzoUnitario)
      costByAccount.set(account, (costByAccount.get(account) ?? 0) + amount)
    })
    if (flat && totali.iva > 0) {
      const account = invoice.costAccount || conti.costi || 'Costi per acquisti'
      costByAccount.set(account, (costByAccount.get(account) ?? 0) + toCents(totali.iva))
    }

    return [
      ...[...costByAccount.entries()].map(([conto, amount]) => ({
        conto,
        descrizione: description,
        gestione: conti.gestione,
        dare: fromCents(amount),
        avere: 0,
      })),
      ...(totali.iva > 0 && !flat
        ? [{ conto: conti.ivaCredito || 'IVA a credito', descrizione: description, gestione: '', dare: totali.iva, avere: 0 }]
        : []),
      ...(totali.imponibile > 0
        ? [{ conto: conti.fornitori || 'Debiti v/fornitori', descrizione: description, gestione: '', dare: 0, avere: totali.imponibile }]
        : []),
      ...(totali.iva > 0
        ? [{
          conto: flat ? conti.ivaAutofatture || 'Debito IVA autofatture' : conti.iva,
          descrizione: description,
          gestione: '',
          dare: 0,
          avere: totali.iva,
        }]
        : []),
    ]
  }

  const movements: LedgerMovement[] = [
    {
      conto: invoice.pagamento?.incassata ? conti.incassi || conti.clienti : conti.clienti,
      descrizione: description,
      gestione: '',
      dare: totali.totale,
      avere: 0,
    },
    ...(totali.ritenuta > 0 ? [{ conto: conti.ritenute, descrizione: description, gestione: '', dare: totali.ritenuta, avere: 0 }] : []),
  ]
  const revenueByAccount = new Map<string, number>()
  invoice.linee.forEach((line) => {
    const account = line.revenueAccount || invoice.revenueAccount || conti.ricavi
    const amount = toCents(line.quantita * line.prezzoUnitario)
    revenueByAccount.set(account, (revenueByAccount.get(account) ?? 0) + amount)
  })
  movements.push(...[...revenueByAccount.entries()].map(([conto, amount]) => ({
    conto,
    descrizione: description,
    gestione: conti.gestione,
    dare: 0,
    avere: fromCents(amount),
  })))
  if (totali.cassa > 0) movements.push({ conto: conti.cassa, descrizione: description, gestione: conti.gestione, dare: 0, avere: totali.cassa })
  if (totali.iva > 0) movements.push({ conto: conti.iva, descrizione: description, gestione: '', dare: 0, avere: totali.iva })
  if (totali.bollo > 0) {
    const stampDutyRecharged = totali.bolloRiaddebitato
      ?? (invoice.bolloRiaddebitatoAlCliente || invoice.marcaDaBollo?.addebitata || false)
    if (!stampDutyRecharged) {
      movements.push({
        conto: conti.costi || 'Imposte e tasse indirette',
        descrizione: description,
        gestione: conti.gestione,
        dare: totali.bollo,
        avere: 0,
      })
    }
    movements.push({ conto: conti.bollo || 'Debiti per imposta di bollo', descrizione: description, gestione: '', dare: 0, avere: totali.bollo })
  }
  if (invoice.documentType === 'TD04') {
    return movements.map((movement) => ({
      ...movement,
      dare: movement.avere,
      avere: movement.dare,
    }))
  }
  return movements
}

const toCents = (amount: number) => Math.round((amount + Number.EPSILON) * 100)
const fromCents = (amount: number) => Number((amount / 100).toFixed(2))
const CASH_ACCOUNT = /(cassa|banca|liquidit|conto corrente|cash|portafoglio|denaro|chiave.*macc.*coffee)/i
const EQUITY_ACCOUNT = /capitale|cap\.\s*sociale|patrimonio netto|riserv|utile\s+(?:d['’]?esercizio|di esercizio)|perdita\s+(?:d['’]?esercizio|di esercizio)|risultato\s+(?:d['’]?esercizio|esercizio)|titolare/i

export function isCashAccount(accountName: string) {
  const name = normalizeAccountName(accountName)
  if (/portafoglio/.test(name) && /titoli|azion|etf|fondi|obbligaz|investiment/.test(name)) return false
  return CASH_ACCOUNT.test(accountName)
}

export function calculateCashBalance(report: Pick<AccountingReports, 'saldi'>) {
  const balanceCents = report.saldi
    .filter(({ conto }) => isCashAccount(conto))
    .reduce((total, account) => total + toCents(account.saldo), 0)
  return fromCents(balanceCents)
}

export function isEquityAccount(accountName: string) {
  return EQUITY_ACCOUNT.test(normalizeAccountName(accountName))
}

export function getBalanceAccountSide(accountName: string, balance: number): 'asset' | 'liability' {
  const name = normalizeAccountName(accountName)
  if (isEquityAccount(accountName)) return 'liability'
  if (/fond[oi].*(rischi|oneri|imposte|tasse)|f\.?\s*do.*(rischi|oneri|imposte|tasse)|rischi|oneri|accantonament/.test(name)) {
    return balance <= 0 ? 'liability' : 'asset'
  }
  if (/immobilizzazioni finanziarie|\bazion(?:i|e)\b|\betf\b|fond[oi]|titoli|obbligaz|partecipaz/.test(name)) {
    return balance < 0 ? 'liability' : 'asset'
  }
  if (/immobil|terren|fabbric|impiant|macchin|attrezz|autovett|automez|arred|brevet|marchi|software|altri beni|chiave/.test(name)) {
    return 'asset'
  }
  if (/rate[io]|riscont[io]/.test(name)) {
    if (/attiv[oi]/.test(name)) return balance < 0 ? 'liability' : 'asset'
    if (/passiv[oi]/.test(name)) return balance > 0 ? 'asset' : 'liability'
    return balance < 0 ? 'liability' : 'asset'
  }
  if (isCashAccount(accountName)) return balance < 0 ? 'liability' : 'asset'
  if (/carta|debit|mutu|finanziament|fornitor|iva a debito/.test(name)) {
    return balance <= 0 ? 'liability' : 'asset'
  }
  if (/credit|client|tribut|erario|depositi|anticipi|ritenute subite/.test(name)) {
    return balance < 0 ? 'liability' : 'asset'
  }
  return balance < 0 ? 'liability' : 'asset'
}

export function buildAccountingReportsForYear(transactions: LedgerTransaction[], year: number): AccountingReports {
  const transactionsByYear = new Map<number, LedgerTransaction[]>()
  transactions.forEach((transaction) => {
    const transactionYear = Number(transaction.data.slice(0, 4))
    if (!Number.isInteger(transactionYear) || transactionYear > year) return
    const annualTransactions = transactionsByYear.get(transactionYear) ?? []
    annualTransactions.push(transaction)
    transactionsByYear.set(transactionYear, annualTransactions)
  })

  const years = [...transactionsByYear.keys(), year].filter((value, index, values) => values.indexOf(value) === index).sort((left, right) => left - right)
  let openingBalances: BalanceOpening[] = []
  let report = buildAccountingReports([], openingBalances)

  years.forEach((annualYear) => {
    report = buildAccountingReports(transactionsByYear.get(annualYear) ?? [], openingBalances)
    if (annualYear < year) {
      openingBalances = [
        ...report.statoPatrimoniale.attivita.map(({ conto, saldo }) => ({ conto, saldo })),
        ...report.statoPatrimoniale.passivita.map(({ conto, saldo }) => ({ conto, saldo: -saldo })),
      ]
    }
  })

  report.quadratura.registrazioniNonQuadrate = transactions.flatMap((transaction) => {
    const transactionYear = Number(transaction.data.slice(0, 4))
    if (!Number.isInteger(transactionYear) || transactionYear > year) return []
    const difference = transactionDifference(transaction)
    return difference === 0 ? [] : [{ id: transaction.id, data: transaction.data, differenza: fromCents(difference) }]
  })

  return report
}

export function buildMonthlyIncomeSeries(transactions: LedgerTransaction[], year: number): MonthlyIncome[] {
  const months = Array.from({ length: 12 }, (_, index) => ({ mese: index + 1, ricavi: 0, costi: 0 }))
  const annualByAccount = new Map<string, number>()
  const monthlyByAccount = new Map<string, Map<number, number>>()

  transactions.forEach((transaction) => {
    if (Number(transaction.data.slice(0, 4)) !== year) return
    const monthIndex = Number(transaction.data.slice(5, 7)) - 1
    if (monthIndex < 0 || monthIndex >= months.length) return

    transaction.movimenti.forEach((movement) => {
      const accountName = movement.conto.trim()
      if (!movement.gestione.trim() || isEquityAccount(accountName)) return
      const net = toCents(movement.dare) - toCents(movement.avere)
      annualByAccount.set(accountName, (annualByAccount.get(accountName) ?? 0) + net)
      const monthly = monthlyByAccount.get(accountName) ?? new Map<number, number>()
      monthly.set(monthIndex, (monthly.get(monthIndex) ?? 0) + net)
      monthlyByAccount.set(accountName, monthly)
    })
  })

  annualByAccount.forEach((annualBalance, accountName) => {
    monthlyByAccount.get(accountName)?.forEach((monthlyBalance, monthIndex) => {
      if (annualBalance < 0) months[monthIndex].ricavi -= monthlyBalance
      else months[monthIndex].costi += monthlyBalance
    })
  })

  return months.map(({ mese, ricavi, costi }) => ({
    mese,
    ricavi: fromCents(ricavi),
    costi: fromCents(costi),
  }))
}

export function buildPayrollIssuePosting(payslip: PayslipResult, worker: WorkerProfile): LedgerMovement[] {
  const period = `${String(payslip.month).padStart(2, '0')}/${payslip.year}`
  const description = `Liquidazione paghe ${period} - ${worker.cognome} ${worker.nome}`

  if (payslip.workerType !== 'subordinate') {
    const compensation = payslip.competenze
    const isOccasional = payslip.workerType === 'occasional'
    const rounding = payslip.arrotondamento ?? 0
    return [
      { conto: 'Compensi collaboratori', descrizione: description, gestione: 'Tipica', dare: compensation, avere: 0 },
      ...(payslip.inpsGestioneSeparataAzienda > 0
        ? [{ conto: 'Contributi INPS c/azienda', descrizione: description, gestione: 'Tipica', dare: payslip.inpsGestioneSeparataAzienda, avere: 0 }]
        : []),
      { conto: 'Debiti v/collaboratori', descrizione: description, gestione: '', dare: 0, avere: payslip.netto },
      { conto: isOccasional ? 'Erario c/ritenute 1040' : 'Erario c/ritenute sportivi', descrizione: description, gestione: '', dare: 0, avere: isOccasional ? payslip.ritenutaAcconto : payslip.irpefSports },
      ...(payslip.marcaDaBollo > 0
        ? [{ conto: 'Debiti per imposta di bollo', descrizione: description, gestione: '', dare: 0, avere: payslip.marcaDaBollo }]
        : []),
      ...(payslip.inpsGestioneSeparata > 0
        ? [{ conto: 'Debiti v/INPS Gestione Separata', descrizione: description, gestione: '', dare: 0, avere: payslip.inpsGestioneSeparata }]
        : []),
      ...(rounding !== 0
        ? [{ conto: 'Differenze arrotondamento paghe', descrizione: description, gestione: 'Tipica', dare: Math.max(0, rounding), avere: Math.max(0, -rounding) }]
        : []),
    ]
  }

  const salary = payslip.competenze
  const employerInps = payslip.inpsAzienda
  const inail = payslip.inailAzienda
  const tfr = payslip.tfrQuotaMese
  const pensionTfr = payslip.pensionFundTfrContribution
  const pensionWorker = payslip.pensionFundWorkerContribution
  const pensionEmployer = payslip.pensionFundEmployerContribution
  const rounding = payslip.arrotondamento ?? 0
  const employeeDebt = payslip.netto
  const employeeInps = payslip.inpsDipendente
  const taxDebt = payslip.irpefNetta + payslip.addizionaleRegionale + payslip.addizionaleComunale

  return [
    { conto: 'Salari e stipendi', descrizione: description, gestione: 'Tipica', dare: salary, avere: 0 },
    { conto: 'Contributi INPS c/azienda', descrizione: description, gestione: 'Tipica', dare: employerInps + inail, avere: 0 },
    ...(tfr > 0 ? [{ conto: 'Quota TFR', descrizione: description, gestione: 'Tipica', dare: tfr, avere: 0 }] : []),
    ...(pensionEmployer + pensionWorker + pensionTfr > 0
      ? [{ conto: 'Contributi fondo pensione c/azienda', descrizione: description, gestione: 'Tipica', dare: pensionEmployer + pensionWorker + pensionTfr, avere: 0 }]
      : []),
    { conto: 'Dipendenti c/retribuzioni', descrizione: description, gestione: '', dare: 0, avere: employeeDebt },
    { conto: 'Debiti v/INPS', descrizione: description, gestione: '', dare: 0, avere: employeeInps + employerInps + inail },
    { conto: 'Erario c/ritenute dipendenti', descrizione: description, gestione: '', dare: 0, avere: taxDebt },
    ...(worker.tfrDestination === 'pension_fund'
      ? [{ conto: 'Debiti v/Fondo Pensione', descrizione: description, gestione: '', dare: 0, avere: pensionTfr + pensionWorker + pensionEmployer }]
      : [{ conto: 'Fondo TFR', descrizione: description, gestione: '', dare: 0, avere: tfr }]),
    ...(rounding !== 0
      ? [{ conto: 'Differenze arrotondamento paghe', descrizione: description, gestione: 'Tipica', dare: Math.max(0, rounding), avere: Math.max(0, -rounding) }]
      : []),
  ].filter((movement) => movement.dare > 0 || movement.avere > 0)
}

export function buildPayrollPaymentPosting(payslip: PayslipResult, worker: WorkerProfile): LedgerMovement[] {
  const period = `${String(payslip.month).padStart(2, '0')}/${payslip.year}`
  const description = `Bonifico paghe ${period} - ${worker.cognome} ${worker.nome}`
  const account = payslip.workerType === 'subordinate'
    ? 'Dipendenti c/retribuzioni'
    : 'Debiti v/collaboratori'
  return [
    { conto: account, descrizione: description, gestione: '', dare: payslip.netto, avere: 0 },
    { conto: 'Banca c/c', descrizione: description, gestione: '', dare: 0, avere: payslip.netto },
  ]
}

export function validateTransaction(transaction: Pick<LedgerTransaction, 'data' | 'movimenti'>) {
  const errors: string[] = []
  const date = new Date(`${transaction.data}T00:00:00.000Z`)

  if (!/^\d{4}-\d{2}-\d{2}$/.test(transaction.data)
    || Number.isNaN(date.getTime())
    || date.toISOString().slice(0, 10) !== transaction.data) {
    errors.push('Inserisci una data valida.')
  }
  if (transaction.movimenti.length < 2) {
    errors.push('La registrazione deve contenere almeno due righe.')
  }

  let totalDebit = 0
  let totalCredit = 0
  transaction.movimenti.forEach((movement, index) => {
    const debit = Number(movement.dare)
    const credit = Number(movement.avere)
    if (!movement.conto.trim()) errors.push(`Indica il conto alla riga ${index + 1}.`)
    if (!Number.isFinite(debit) || !Number.isFinite(credit) || debit < 0 || credit < 0) {
      errors.push(`Gli importi alla riga ${index + 1} non sono validi.`)
      return
    }
    const debitCents = toCents(debit)
    const creditCents = toCents(credit)
    if ((debitCents > 0) === (creditCents > 0)) {
      errors.push(`Compila solo Dare oppure Avere alla riga ${index + 1}.`)
    }
    totalDebit += debitCents
    totalCredit += creditCents
  })

  if (totalDebit === 0 || totalCredit === 0 || totalDebit !== totalCredit) {
    errors.push('Il totale Dare deve essere uguale al totale Avere e maggiore di zero.')
  }
  return errors
}

export function buildAccountingReports(transactions: LedgerTransaction[], openingBalances: BalanceOpening[] = []): AccountingReports {
  const accounts = new Map<string, { dare: number; avere: number }>()
  const patrimonialBalances = new Map<string, number>()
  const incomeByAccount = new Map<string, { conto: string; gestione: string; saldo: number }>()
  const dailyCashChanges = new Map<string, number>()
  const managements = new Set<string>()
  const unbalancedTransactions: Array<{ id: string; data: string; differenza: number }> = []

  openingBalances.forEach(({ conto, saldo }) => {
    if (!conto || !Number.isFinite(saldo) || saldo === 0) return
    const amount = toCents(saldo)
    const account = accounts.get(conto) ?? { dare: 0, avere: 0 }
    account.dare += Math.max(amount, 0)
    account.avere += Math.max(-amount, 0)
    accounts.set(conto, account)
    patrimonialBalances.set(conto, (patrimonialBalances.get(conto) ?? 0) + amount)
  })

  transactions.forEach((transaction) => {
    let transactionDare = 0
    let transactionAvere = 0
    transaction.movimenti.forEach((movement) => {
      const accountName = movement.conto.trim()
      if (!accountName) return

      const debit = toCents(movement.dare)
      const credit = toCents(movement.avere)
      transactionDare += debit
      transactionAvere += credit
      const account = accounts.get(accountName) ?? { dare: 0, avere: 0 }
      account.dare += debit
      account.avere += credit
      accounts.set(accountName, account)

      if (movement.gestione.trim() && !isEquityAccount(accountName)) {
        const management = movement.gestione.trim()
        managements.add(management)
        const incomeKey = `${accountName}\u0000${management.toLocaleLowerCase('it')}`
        const income = incomeByAccount.get(incomeKey) ?? { conto: accountName, gestione: management, saldo: 0 }
        income.saldo += debit - credit
        incomeByAccount.set(incomeKey, income)
      } else {
        patrimonialBalances.set(accountName, (patrimonialBalances.get(accountName) ?? 0) + debit - credit)
      }

      if (isCashAccount(accountName)) {
        dailyCashChanges.set(
          transaction.data,
          (dailyCashChanges.get(transaction.data) ?? 0) + debit - credit,
        )
      }
    })
    if (transactionDare !== transactionAvere) {
      unbalancedTransactions.push({
        id: transaction.id,
        data: transaction.data,
        differenza: fromCents(transactionDare - transactionAvere),
      })
    }
  })

  const saldi = [...accounts.entries()]
    .map(([conto, amounts]) => ({
      conto,
      totale_dare: fromCents(amounts.dare),
      totale_avere: fromCents(amounts.avere),
      saldo: fromCents(amounts.dare - amounts.avere),
    }))
    .sort((left, right) => left.conto.localeCompare(right.conto, 'it'))

  const righe = [...incomeByAccount.values()]
    .map((income) => ({
      conto: income.conto,
      gestione: income.gestione,
      ricavi: fromCents(Math.max(-income.saldo, 0)),
      costi: fromCents(Math.max(income.saldo, 0)),
      saldo: fromCents(-income.saldo),
    }))
    .sort((left, right) => left.conto.localeCompare(right.conto, 'it') || left.gestione.localeCompare(right.gestione, 'it'))
  const ricaviCents = righe.reduce((sum, line) => sum + toCents(line.ricavi), 0)
  const costiCents = righe.reduce((sum, line) => sum + toCents(line.costi), 0)
  const utileCents = ricaviCents - costiCents

  const attivita: AccountBalance[] = []
  const passivita: Array<{ conto: string; saldo: number }> = []
  patrimonialBalances.forEach((balance, conto) => {
    if (balance === 0) return
    if (getBalanceAccountSide(conto, fromCents(balance)) === 'asset') {
      attivita.push({
        conto,
        totale_dare: fromCents(Math.max(balance, 0)),
        totale_avere: fromCents(Math.max(-balance, 0)),
        saldo: fromCents(balance),
      })
    } else {
      passivita.push({ conto, saldo: fromCents(-balance) })
    }
  })
  if (utileCents !== 0) {
    const resultAccount = passivita.find((account) => /risultato d['’]esercizio/i.test(account.conto))
    if (resultAccount) resultAccount.saldo = fromCents(toCents(resultAccount.saldo) + utileCents)
    else passivita.push({ conto: "Risultato d'esercizio", saldo: fromCents(utileCents) })
  }

  let runningCash = 0
  const liquidita = [...dailyCashChanges.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([data, change]) => {
      runningCash += change
      return { data, saldo: fromCents(runningCash), variazione: fromCents(change) }
    })

  const totalDebitCents = [...accounts.values()].reduce((total, account) => total + account.dare, 0)
  const totalCreditCents = [...accounts.values()].reduce((total, account) => total + account.avere, 0)
  return {
    quadratura: {
      dare: fromCents(totalDebitCents),
      avere: fromCents(totalCreditCents),
      differenza: fromCents(totalDebitCents - totalCreditCents),
      registrazioniNonQuadrate: unbalancedTransactions,
    },
    saldi,
    contoEconomico: {
      righe,
      ricavi: fromCents(ricaviCents),
      costi: fromCents(costiCents),
      utile: fromCents(utileCents),
    },
    statoPatrimoniale: {
      attivita,
      passivita,
      totaleAttivita: fromCents(attivita.reduce((sum, account) => sum + toCents(account.saldo), 0)),
      totalePassivita: fromCents(passivita.reduce((sum, account) => sum + toCents(account.saldo), 0)),
    },
    liquidita,
    conti: saldi.map((account) => account.conto),
    gestioni: [...managements].sort((left, right) => left.localeCompare(right, 'it')),
  }
}

function transactionDifference(transaction: LedgerTransaction) {
  const totals = transaction.movimenti.reduce(
    (result, movement) => {
      result.dare += toCents(movement.dare)
      result.avere += toCents(movement.avere)
      return result
    },
    { dare: 0, avere: 0 },
  )
  return totals.dare - totals.avere
}

function normalizeAccountName(name: string) {
  return name.toLocaleLowerCase('it').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}
