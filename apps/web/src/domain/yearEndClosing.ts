import type { LedgerMovement, LedgerTransaction } from './accounting'
import type { AccountNature } from './accountingControls'

export interface YearEndClosingOptions {
  accountNatures: Record<string, AccountNature>
  resultAccount?: string
}

export interface TrialBalanceTotals {
  dare: number
  avere: number
  differenza: number
}

export interface YearEndClosingPlan {
  esercizio: number
  chiusuraEconomici: LedgerTransaction | null
  chiusuraPatrimoniali: LedgerTransaction | null
  riaperturaPatrimoniali: LedgerTransaction | null
  quadratura: {
    chiusuraEconomici: TrialBalanceTotals
    chiusuraPatrimoniali: TrialBalanceTotals
    riaperturaPatrimoniali: TrialBalanceTotals
  }
}

const cents = (amount: number) => Math.round((amount + Number.EPSILON) * 100)
const euro = (amount: number) => Number((amount / 100).toFixed(2))
const formatEuro = (amountCents: number) => `${new Intl.NumberFormat('it-IT', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}).format(amountCents / 100)} €`
const DEFAULT_RESULT_ACCOUNT = "Risultato d'esercizio"
interface AccountBalance {
  conto: string
  saldo: number
}

export function generateIncomeClosing(
  transactions: LedgerTransaction[],
  year: number,
  options: YearEndClosingOptions,
): LedgerTransaction | null {
  validateYear(year)
  const balances = balancesThroughDate(transactions, `${year}-12-31`, year)
  const accountNatures = normalizeAccountNatures(options.accountNatures)
  const movements: LedgerMovement[] = []
  let totalDebit = 0
  let totalCredit = 0
  const incomeAccounts = [...balances.entries()]

  incomeAccounts
    .filter(([account, { saldo }]) => saldo !== 0
      && (accountNatures.get(account) === 'cost' || accountNatures.get(account) === 'revenue'))
    .sort(([, left], [, right]) => left.conto.localeCompare(right.conto, 'it'))
    .forEach(([, { conto, saldo }]) => {
      const amount = Math.abs(saldo)
      const movement: LedgerMovement = {
        conto,
        descrizione: `Chiusura conto economico ${year}`,
        gestione: '',
        dare: saldo < 0 ? euro(amount) : 0,
        avere: saldo > 0 ? euro(amount) : 0,
      }
      movements.push(movement)
      totalDebit += cents(movement.dare)
      totalCredit += cents(movement.avere)
    })

  if (!movements.length) return null
  const resultDebit = Math.max(0, totalCredit - totalDebit)
  const resultCredit = Math.max(0, totalDebit - totalCredit)
  if (resultDebit || resultCredit) {
    movements.push({
      conto: options.resultAccount?.trim() || DEFAULT_RESULT_ACCOUNT,
      descrizione: `Chiusura risultato d'esercizio ${year}`,
      gestione: '',
      dare: euro(resultDebit),
      avere: euro(resultCredit),
    })
  }
  const closing = makeTransaction(`chiusura-economici-${year}`, `${year}-12-31`, movements)
  assertBalanced(closing)
  return closing
}

export function generateBalanceSheetClosing(
  transactions: LedgerTransaction[],
  year: number,
  options: YearEndClosingOptions,
): LedgerTransaction | null {
  validateYear(year)
  const closingDate = `${year}-12-31`
  const balances = balancesThroughDate(transactions, closingDate)
  const accountNatures = normalizeAccountNatures(options.accountNatures)
  const resultAccount = options.resultAccount?.trim() || DEFAULT_RESULT_ACCOUNT
  const resultKey = normalizeAccountName(resultAccount)
  const configuredResultNature = accountNatures.get(resultKey)
  if (configuredResultNature && configuredResultNature !== 'equity') {
    throw new Error('Il conto risultato d’esercizio deve essere classificato come patrimonio netto.')
  }

  const patrimonialBalances = new Map<string, number>()
  balances.forEach(({ saldo }, account) => {
    if (saldo === 0) return
    const nature = account === resultKey ? 'equity' : accountNatures.get(account)
    if (!nature) throw new Error(`Classificazione contabile mancante per il conto "${account}".`)
    if (nature === 'asset' || nature === 'liability' || nature === 'equity') {
      patrimonialBalances.set(account, saldo)
    }
  })

  const totalBalance = [...patrimonialBalances.values()].reduce((total, balance) => total + balance, 0)
  if (totalBalance !== 0) {
    throw new Error(`I conti patrimoniali non quadrano al ${closingDate}: differenza ${formatEuro(totalBalance)}.`)
  }

  const movements = [...patrimonialBalances.entries()]
    .filter(([, balance]) => balance !== 0)
    .sort(([left], [right]) => {
      const leftName = balances.get(left)?.conto || left
      const rightName = balances.get(right)?.conto || right
      return leftName.localeCompare(rightName, 'it')
    })
    .map(([account, balance]): LedgerMovement => ({
      conto: balances.get(account)?.conto || account,
      descrizione: `Chiusura patrimoniale ${year}`,
      gestione: '',
      dare: balance < 0 ? euro(-balance) : 0,
      avere: balance > 0 ? euro(balance) : 0,
    }))
  if (!movements.length) return null

  const closing = makeTransaction(`chiusura-patrimoniale-${year}`, closingDate, movements)
  assertBalanced(closing)
  return closing
}

export function generateBalanceSheetReopening(
  closing: LedgerTransaction,
  fiscalYear: number,
): LedgerTransaction {
  validateYear(fiscalYear)
  assertBalanced(closing)
  if (closing.data !== `${fiscalYear}-12-31`) {
    throw new Error('La chiusura patrimoniale deve essere datata al 31/12 dell’esercizio.')
  }
  const nextYear = fiscalYear + 1
  const movements = closing.movimenti.map((movement): LedgerMovement => ({
    ...movement,
    descrizione: `Riapertura esercizio ${nextYear}`,
    dare: movement.avere,
    avere: movement.dare,
  }))
  const reopening = makeTransaction(`riapertura-patrimoniale-${nextYear}`, `${nextYear}-01-01`, movements)
  assertBalanced(reopening)
  return reopening
}

export function generateYearEndClosingPlan(
  transactions: LedgerTransaction[],
  year: number,
  options: YearEndClosingOptions,
): YearEndClosingPlan {
  validateYear(year)
  const chiusuraEconomici = generateIncomeClosing(transactions, year, options)
  const afterIncomeClosing = chiusuraEconomici
    ? [...transactions, chiusuraEconomici]
    : transactions
  const chiusuraPatrimoniali = generateBalanceSheetClosing(afterIncomeClosing, year, options)
  const riaperturaPatrimoniali = chiusuraPatrimoniali
    ? generateBalanceSheetReopening(chiusuraPatrimoniali, year)
    : null
  return {
    esercizio: year,
    chiusuraEconomici,
    chiusuraPatrimoniali,
    riaperturaPatrimoniali,
    quadratura: {
      chiusuraEconomici: totals(chiusuraEconomici),
      chiusuraPatrimoniali: totals(chiusuraPatrimoniali),
      riaperturaPatrimoniali: totals(riaperturaPatrimoniali),
    },
  }
}

function balancesThroughDate(
  transactions: LedgerTransaction[],
  throughDate: string,
  exactYear?: number,
): Map<string, AccountBalance> {
  const balances = new Map<string, AccountBalance>()
  transactions.forEach((transaction) => {
    parseIsoDate(transaction.data)
    if (transaction.data > throughDate) return
    if (exactYear !== undefined && Number(transaction.data.slice(0, 4)) !== exactYear) return
    if (transaction.movimenti.length < 2) {
      throw new Error(`La scrittura "${transaction.id}" deve contenere almeno due righe.`)
    }
    let transactionDebit = 0
    let transactionCredit = 0
    transaction.movimenti.forEach((movement) => {
      if (!Number.isFinite(movement.dare) || !Number.isFinite(movement.avere)
        || movement.dare < 0 || movement.avere < 0) {
        throw new Error(`Importo non valido nella scrittura "${transaction.id}".`)
      }
      if ((movement.dare > 0) === (movement.avere > 0)) {
        throw new Error(`La riga contabile della scrittura "${transaction.id}" deve avere un solo importo Dare o Avere.`)
      }
      const account = movement.conto.trim()
      if (!account) throw new Error(`Conto mancante nella scrittura "${transaction.id}".`)
      const key = normalizeAccountName(account)
      const balance = balances.get(key)
      balances.set(key, {
        conto: balance?.conto || account,
        saldo: (balance?.saldo || 0) + cents(movement.dare) - cents(movement.avere),
      })
      transactionDebit += cents(movement.dare)
      transactionCredit += cents(movement.avere)
    })
    if (transactionDebit !== transactionCredit) {
      throw new Error(`La scrittura "${transaction.id}" non è quadrata: differenza ${formatEuro(transactionDebit - transactionCredit)}.`)
    }
  })
  return balances
}

function normalizeAccountNatures(
  accountNatures: Record<string, AccountNature>,
): Map<string, AccountNature> {
  return new Map(Object.entries(accountNatures).map(([account, nature]) => [
    normalizeAccountName(account),
    nature,
  ]))
}

function normalizeAccountName(account: string): string {
  return account.trim().toLocaleLowerCase('it').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

function makeTransaction(id: string, date: string, movements: LedgerMovement[]): LedgerTransaction {
  return {
    id,
    data: date,
    totale: movements.reduce((total, movement) => total + cents(movement.dare), 0) / 100,
    movimenti: movements,
  }
}

function totals(transaction: LedgerTransaction | null): TrialBalanceTotals {
  if (!transaction) return { dare: 0, avere: 0, differenza: 0 }
  const dare = transaction.movimenti.reduce((total, movement) => total + cents(movement.dare), 0)
  const avere = transaction.movimenti.reduce((total, movement) => total + cents(movement.avere), 0)
  return {
    dare: euro(dare),
    avere: euro(avere),
    differenza: euro(dare - avere),
  }
}

function assertBalanced(transaction: LedgerTransaction): void {
  if (transaction.movimenti.length < 2) {
    throw new Error(`La scrittura "${transaction.id}" deve contenere almeno due righe.`)
  }
  transaction.movimenti.forEach((movement) => {
    if (!Number.isFinite(movement.dare) || !Number.isFinite(movement.avere)
      || movement.dare < 0 || movement.avere < 0
      || (movement.dare > 0) === (movement.avere > 0)) {
      throw new Error(`La scrittura "${transaction.id}" contiene una riga contabile non valida.`)
    }
  })
  const summary = totals(transaction)
  if (summary.differenza !== 0) {
    throw new Error(`La scrittura "${transaction.id}" non è quadrata.`)
  }
}

function validateYear(year: number): void {
  if (!Number.isInteger(year) || year < 1000 || year > 9998) {
    throw new Error('Indica un esercizio valido tra 1000 e 9998.')
  }
}

function parseIsoDate(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`Data non valida: ${value}.`)
  const date = new Date(`${value}T00:00:00.000Z`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error(`Data non valida: ${value}.`)
  }
  return date
}
