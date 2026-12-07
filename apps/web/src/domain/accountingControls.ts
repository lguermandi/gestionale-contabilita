import type { LedgerTransaction } from './accounting'

export interface PeriodLockConfig {
  lockedUntilDate?: string
  lockedPeriods?: string[]
  lockedYears?: number[]
}

export interface AdministrativeUnlock {
  ruolo: 'amministratore'
  motivazione: string
}

export type AccountNature = 'cost' | 'revenue' | 'asset' | 'liability' | 'equity'

export interface JournalEntryForTesting extends LedgerTransaction {
  manuale?: boolean
  createdAt?: string
}

export type JournalAnomalyType =
  | 'unbalanced'
  | 'invalid_amount'
  | 'weekend'
  | 'holiday'
  | 'round_amount'
  | 'manual_entry'
  | 'outside_business_hours'
  | 'near_month_end'
  | 'near_year_end'
  | 'economic_without_management'
  | 'patrimonial_with_management'

export interface JournalAnomalyFlag {
  tipo: JournalAnomalyType
  gravita: 'low' | 'medium' | 'high'
  descrizione: string
  importo?: number
  conto?: string
}

export interface JournalEntryAnalysis {
  transactionId: string
  anomalyFlags: JournalAnomalyFlag[]
}

export interface JournalTestingOptions {
  holidays?: string[]
  accountNatures?: Record<string, AccountNature>
  roundAmountThreshold?: number
  roundAmountStep?: number
  businessHoursStart?: number
  businessHoursEnd?: number
  daysNearMonthEnd?: number
  daysNearYearEnd?: number
}

export type AuditAction = 'create' | 'update' | 'delete' | 'close' | 'reopen' | 'reconcile'

export interface AuditLogEntry {
  timestamp: string
  azione: AuditAction
  targetId: string
  sintesiModifiche: string
  entityId?: string
  userId?: string
  dettaglio?: Record<string, unknown>
}

const cents = (amount: number) => Math.round((amount + Number.EPSILON) * 100)
const euro = (amount: number) => Number((amount / 100).toFixed(2))
const formatEuro = (amountCents: number) => `${new Intl.NumberFormat('it-IT', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}).format(amountCents / 100)} €`

export function assertPeriodUnlocked(
  entryDate: string,
  lockConfig: PeriodLockConfig,
  administrativeUnlock?: AdministrativeUnlock,
): void {
  const date = parseIsoDate(entryDate)
  if (lockConfig.lockedUntilDate) parseIsoDate(lockConfig.lockedUntilDate)
  lockConfig.lockedPeriods?.forEach((period) => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
      throw new Error(`Periodo di blocco non valido: ${period}.`)
    }
  })
  lockConfig.lockedYears?.forEach((year) => {
    if (!Number.isInteger(year) || year < 1000 || year > 9999) {
      throw new Error(`Esercizio bloccato non valido: ${year}.`)
    }
  })
  const period = entryDate.slice(0, 7)
  const year = date.getUTCFullYear()
  const locked = Boolean(lockConfig.lockedUntilDate && entryDate <= lockConfig.lockedUntilDate)
    || Boolean(lockConfig.lockedPeriods?.includes(period))
    || Boolean(lockConfig.lockedYears?.includes(year))
  if (!locked) return

  if (administrativeUnlock?.ruolo === 'amministratore' && administrativeUnlock.motivazione.trim()) return
  throw new Error(`Il periodo contabile del ${entryDate} è bloccato.`)
}

export function analyzeJournalEntries(
  transactions: JournalEntryForTesting[],
  options: JournalTestingOptions = {},
): JournalEntryAnalysis[] {
  const thresholdCents = cents(options.roundAmountThreshold ?? 10_000)
  const stepCents = cents(options.roundAmountStep ?? 1_000)
  const startHour = options.businessHoursStart ?? 7
  const endHour = options.businessHoursEnd ?? 20
  const monthEndWindow = options.daysNearMonthEnd ?? 3
  const yearEndWindow = options.daysNearYearEnd ?? 3
  validateTestingOptions(thresholdCents, stepCents, startHour, endHour, monthEndWindow, yearEndWindow)
  const holidaySet = new Set((options.holidays || []).map((date) => {
    parseIsoDate(date)
    return date
  }))

  return transactions.map((transaction) => {
    const date = parseIsoDate(transaction.data)
    const flags: JournalAnomalyFlag[] = []
    let totalDebit = 0
    let totalCredit = 0
    let invalidAmount = false
    transaction.movimenti.forEach((movement) => {
      if (!Number.isFinite(movement.dare) || !Number.isFinite(movement.avere)
        || movement.dare < 0 || movement.avere < 0) {
        invalidAmount = true
        return
      }
      const debitCents = cents(movement.dare)
      const creditCents = cents(movement.avere)
      totalDebit += debitCents
      totalCredit += creditCents
      const amountCents = Math.max(debitCents, creditCents)
      if (amountCents > 0 && amountCents >= thresholdCents && amountCents % stepCents === 0) {
        flags.push({
          tipo: 'round_amount',
          gravita: 'medium',
          descrizione: `Importo tondo insolito sopra soglia sul conto "${movement.conto}".`,
          importo: euro(amountCents),
          conto: movement.conto,
        })
      }
      const nature = options.accountNatures?.[movement.conto]
      if (nature === 'cost' || nature === 'revenue') {
        if (!movement.gestione.trim()) {
          flags.push({
            tipo: 'economic_without_management',
            gravita: 'medium',
            descrizione: `Movimento economico senza gestione sul conto "${movement.conto}".`,
            conto: movement.conto,
          })
        }
      } else if (nature && movement.gestione.trim()) {
        flags.push({
          tipo: 'patrimonial_with_management',
          gravita: 'low',
          descrizione: `Movimento patrimoniale con gestione sul conto "${movement.conto}".`,
          conto: movement.conto,
        })
      }
    })

    if (invalidAmount) {
      flags.push({
        tipo: 'invalid_amount',
        gravita: 'high',
        descrizione: 'La scrittura contiene importi non validi o negativi.',
      })
    }
    if (totalDebit !== totalCredit) {
      flags.push({
        tipo: 'unbalanced',
        gravita: 'high',
        descrizione: `Scrittura sbilanciata: Dare ${formatEuro(totalDebit)}, Avere ${formatEuro(totalCredit)}.`,
        importo: euro(Math.abs(totalDebit - totalCredit)),
      })
    }
    const weekday = date.getUTCDay()
    if (weekday === 0 || weekday === 6) {
      flags.push({
        tipo: 'weekend',
        gravita: 'medium',
        descrizione: 'Registrazione datata nel fine settimana.',
      })
    }
    if (holidaySet.has(transaction.data)) {
      flags.push({
        tipo: 'holiday',
        gravita: 'medium',
        descrizione: 'Registrazione datata in un giorno festivo configurato.',
      })
    }
    if (transaction.manuale) {
      flags.push({
        tipo: 'manual_entry',
        gravita: 'low',
        descrizione: 'Registrazione inserita manualmente.',
      })
    }
    if (transaction.createdAt) {
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(transaction.createdAt)) {
        throw new Error(`Timestamp di creazione non valido: ${transaction.createdAt}.`)
      }
      const createdAt = new Date(transaction.createdAt)
      if (Number.isNaN(createdAt.getTime())) throw new Error(`Timestamp di creazione non valido: ${transaction.createdAt}.`)
      const hour = createdAt.getUTCHours()
      if (hour < startHour || hour >= endHour) {
        flags.push({
          tipo: 'outside_business_hours',
          gravita: 'medium',
          descrizione: 'Registrazione creata fuori dall’orario lavorativo configurato.',
        })
      }
    }

    const lastDayOfMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
    if (date.getUTCDate() > lastDayOfMonth - monthEndWindow) {
      flags.push({
        tipo: 'near_month_end',
        gravita: 'low',
        descrizione: 'Registrazione a ridosso della fine del mese.',
      })
    }
    const lastDayOfYear = isLeapYear(date.getUTCFullYear()) ? 366 : 365
    const dayOfYear = Math.floor((date.getTime() - Date.UTC(date.getUTCFullYear(), 0, 1)) / 86_400_000) + 1
    if (dayOfYear > lastDayOfYear - yearEndWindow) {
      flags.push({
        tipo: 'near_year_end',
        gravita: 'medium',
        descrizione: 'Registrazione a ridosso della fine dell’esercizio.',
      })
    }

    return { transactionId: transaction.id, anomalyFlags: flags }
  })
}

function validateTestingOptions(
  thresholdCents: number,
  stepCents: number,
  startHour: number,
  endHour: number,
  monthEndWindow: number,
  yearEndWindow: number,
): void {
  if (!Number.isFinite(thresholdCents) || thresholdCents < 0) {
    throw new Error('La soglia per gli importi tondi deve essere non negativa.')
  }
  if (!Number.isFinite(stepCents) || stepCents <= 0) {
    throw new Error('Il passo per gli importi tondi deve essere maggiore di zero.')
  }
  if (!Number.isInteger(startHour) || !Number.isInteger(endHour)
    || startHour < 0 || endHour > 24 || startHour >= endHour) {
    throw new Error('L’intervallo lavorativo configurato non è valido.')
  }
  if (!Number.isInteger(monthEndWindow) || monthEndWindow < 1 || monthEndWindow > 31
    || !Number.isInteger(yearEndWindow) || yearEndWindow < 1 || yearEndWindow > 366) {
    throw new Error('La finestra di fine periodo configurata non è valida.')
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

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
}
