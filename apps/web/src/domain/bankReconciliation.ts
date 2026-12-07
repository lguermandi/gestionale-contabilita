import type { LedgerMovement, LedgerTransaction } from './accounting'

export interface BankStatementLine {
  id: string
  data: string
  importo: number
  descrizione: string
  riferimento?: string
}

function parseOptionalAmount(value: string): number | null {
  return value.trim() ? parseLocalizedAmount(value) : 0
}

export type ReconciliationStatus =
  | 'matched'
  | 'unmatched_statement'
  | 'unmatched_ledger'
  | 'potential_duplicate'

export interface ReconciliationResult {
  stato: ReconciliationStatus
  rigaEstratto?: BankStatementLine
  scrittura?: LedgerTransaction
}

export interface ReconciliationOptions {
  tolleranzaGiorni?: number
  tolleranzaImporto?: number
  contoBancario?: string
}

export interface BankPostingAccounts {
  banca: string
  costoAddebiti: string
  ricavoAccrediti: string
  commissioni?: string
  interessiPassivi?: string
  interessiAttivi?: string
}

const cents = (amount: number) => Math.round((amount + Number.EPSILON) * 100)
const euro = (amount: number) => Number((amount / 100).toFixed(2))

const DATE_HEADERS = ['data', 'date', 'booking date', 'transaction date', 'data operazione', 'data valuta']
const AMOUNT_HEADERS = ['importo', 'amount', 'valore', 'total']
const DEBIT_HEADERS = ['dare', 'debit', 'addebito', 'uscite']
const CREDIT_HEADERS = ['avere', 'credit', 'accredito', 'entrate']
const DESCRIPTION_HEADERS = ['descrizione', 'description', 'causale', 'memo', 'name', 'beneficiario']
const REFERENCE_HEADERS = ['riferimento', 'reference', 'id', 'fitid', 'numero operazione']

export function parseBankCsv(csv: string): BankStatementLine[] {
  if (!csv.trim()) return []
  const delimiter = detectDelimiter(csv)
  const rows = parseCsvRows(csv, delimiter).filter((row) => row.some((field) => field.trim()))
  if (!rows.length) return []

  const normalizedHeader = rows[0].map(normalizeHeader)
  const dateIndex = findHeader(normalizedHeader, DATE_HEADERS)
  const amountIndex = findHeader(normalizedHeader, AMOUNT_HEADERS)
  const debitIndex = findHeader(normalizedHeader, DEBIT_HEADERS)
  const creditIndex = findHeader(normalizedHeader, CREDIT_HEADERS)
  const descriptionIndex = findHeader(normalizedHeader, DESCRIPTION_HEADERS)
  const referenceIndex = findHeader(normalizedHeader, REFERENCE_HEADERS)
  const hasHeader = dateIndex >= 0 && (amountIndex >= 0 || debitIndex >= 0 || creditIndex >= 0)
  const columns = hasHeader
    ? {
      date: dateIndex,
      amount: amountIndex,
      debit: debitIndex,
      credit: creditIndex,
      description: descriptionIndex,
      reference: referenceIndex,
    }
    : { date: 0, amount: 2, debit: -1, credit: -1, description: 1, reference: 3 }

  return rows.slice(hasHeader ? 1 : 0).map((row, index) => {
    const lineNumber = index + (hasHeader ? 2 : 1)
    const data = normalizeBankDate(row[columns.date] || '')
    if (!data) throw new Error(`Data non valida alla riga ${lineNumber} del CSV.`)

    let amount: number
    if (columns.amount >= 0) {
      const parsed = parseLocalizedAmount(row[columns.amount] || '')
      if (parsed === null) throw new Error(`Importo non valido alla riga ${lineNumber} del CSV.`)
      amount = parsed
    } else {
      const debit = columns.debit >= 0 ? parseOptionalAmount(row[columns.debit] || '') : 0
      const credit = columns.credit >= 0 ? parseOptionalAmount(row[columns.credit] || '') : 0
      if (debit === null || credit === null) throw new Error(`Importo non valido alla riga ${lineNumber} del CSV.`)
      amount = credit - debit
    }

    return {
      id: `csv-${lineNumber}`,
      data,
      importo: euro(cents(amount)),
      descrizione: (row[columns.description] || '').trim(),
      ...(columns.reference >= 0 && row[columns.reference]?.trim()
        ? { riferimento: row[columns.reference].trim() }
        : {}),
    }
  })
}

export function parseBankOfx(ofx: string): BankStatementLine[] {
  const blocks = [...ofx.matchAll(
    /<STMTTRN>([\s\S]*?)(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>|<\/CCSTMTRN>|$)/gi,
  )]
  return blocks.map((match, index) => {
    const block = match[1]
    const rawDate = ofxValue(block, 'DTPOSTED')
    const data = normalizeBankDate(rawDate.slice(0, 8))
    const amount = parseLocalizedAmount(ofxValue(block, 'TRNAMT'))
    if (!data) throw new Error(`Data non valida nella transazione OFX ${index + 1}.`)
    if (amount === null) throw new Error(`Importo non valido nella transazione OFX ${index + 1}.`)
    const description = [ofxValue(block, 'NAME'), ofxValue(block, 'MEMO')]
      .filter(Boolean)
      .join(' - ')
    const reference = ofxValue(block, 'FITID')
    return {
      id: `ofx-${reference || index + 1}`,
      data,
      importo: euro(cents(amount)),
      descrizione: description,
      ...(reference ? { riferimento: reference } : {}),
    }
  })
}

export function matchBankStatement(
  statementLines: BankStatementLine[],
  transactions: LedgerTransaction[],
  options: ReconciliationOptions = {},
): ReconciliationResult[] {
  const dayTolerance = Math.max(0, Math.floor(options.tolleranzaGiorni ?? 3))
  const amountTolerance = Math.max(0, cents(options.tolleranzaImporto ?? 0))
  const ledgerLines = transactions.flatMap((transaction) => {
    const cashMovements = transaction.movimenti.filter((movement) => (
      options.contoBancario
        ? normalizeText(movement.conto) === normalizeText(options.contoBancario)
        : isBankAccount(movement.conto)
    ))
    const amountCents = cashMovements.reduce((sum, movement) => (
      sum + cents(movement.dare) - cents(movement.avere)
    ), 0)
    return amountCents === 0 ? [] : [{ transaction, amountCents }]
  })

  const usedLedgerIds = new Set<string>()
  const statementKeys = new Set<string>()
  const result: ReconciliationResult[] = statementLines.map((line) => {
    const key = `${line.data}|${cents(line.importo)}|${normalizeText(line.riferimento || line.descrizione)}`
    const repeatedStatementLine = statementKeys.has(key)
    statementKeys.add(key)

    const lineDate = parseDate(line.data)
    const candidates = ledgerLines.filter(({ transaction, amountCents }) => {
      const transactionDate = parseDate(transaction.data)
      const dateDistance = Math.abs(daysBetween(lineDate, transactionDate))
      return dateDistance <= dayTolerance
        && Math.abs(amountCents - cents(line.importo)) <= amountTolerance
    })

    if (repeatedStatementLine || candidates.length > 1
      || candidates.some(({ transaction }) => usedLedgerIds.has(transaction.id))) {
      return { stato: 'potential_duplicate' as const, rigaEstratto: line }
    }
    if (candidates.length === 1) {
      usedLedgerIds.add(candidates[0].transaction.id)
      return { stato: 'matched' as const, rigaEstratto: line, scrittura: candidates[0].transaction }
    }
    return { stato: 'unmatched_statement' as const, rigaEstratto: line }
  })

  ledgerLines.forEach(({ transaction }) => {
    if (!usedLedgerIds.has(transaction.id)) {
      result.push({ stato: 'unmatched_ledger', scrittura: transaction })
    }
  })
  return result
}

export function createMissingLedgerDrafts(
  results: ReconciliationResult[],
  accounts: BankPostingAccounts,
  gestione = '',
): LedgerTransaction[] {
  if (!accounts.banca.trim() || !accounts.costoAddebiti.trim() || !accounts.ricavoAccrediti.trim()) {
    throw new Error('Configura i conti banca, costo addebiti e ricavo accrediti.')
  }

  return results.flatMap(({ stato, rigaEstratto }, index) => {
    if (stato !== 'unmatched_statement' || !rigaEstratto || cents(rigaEstratto.importo) === 0) return []
    const amountCents = Math.abs(cents(rigaEstratto.importo))
    const incoming = cents(rigaEstratto.importo) > 0
    const description = rigaEstratto.descrizione || 'Movimento estratto conto'
    const normalizedDescription = normalizeText(description)
    const counterpart = normalizedDescription.includes('commission')
      ? accounts.commissioni || accounts.costoAddebiti
      : normalizedDescription.includes('interess')
        ? incoming
          ? accounts.interessiAttivi || accounts.ricavoAccrediti
          : accounts.interessiPassivi || accounts.costoAddebiti
        : incoming ? accounts.ricavoAccrediti : accounts.costoAddebiti
    const bankMovement: LedgerMovement = {
      conto: accounts.banca,
      descrizione: description,
      gestione: '',
      dare: incoming ? euro(amountCents) : 0,
      avere: incoming ? 0 : euro(amountCents),
    }
    const counterpartMovement: LedgerMovement = {
      conto: counterpart,
      descrizione: description,
      gestione,
      dare: incoming ? 0 : euro(amountCents),
      avere: incoming ? euro(amountCents) : 0,
    }
    return [{
      id: `bank-${rigaEstratto.riferimento || rigaEstratto.id || index + 1}`,
      data: rigaEstratto.data,
      totale: euro(amountCents),
      movimenti: [bankMovement, counterpartMovement],
    }]
  })
}

function parseCsvRows(source: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    if (char === '"') {
      if (quoted && source[index + 1] === '"') {
        field += '"'
        index += 1
      } else {
        quoted = !quoted
      }
    } else if (char === delimiter && !quoted) {
      row.push(field)
      field = ''
    } else if ((char === '\n' || char === '\r') && !quoted) {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
      if (char === '\r' && source[index + 1] === '\n') index += 1
    } else {
      field += char
    }
  }
  if (quoted) throw new Error('Il CSV contiene un campo tra virgolette non chiuso.')
  if (field || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

function detectDelimiter(source: string): string {
  const firstLine = source.split(/\r?\n/).find((line) => line.trim()) || ''
  const counts = [';', ','].map((delimiter) => {
    let quoted = false
    let count = 0
    for (let index = 0; index < firstLine.length; index += 1) {
      if (firstLine[index] === '"') quoted = !quoted
      else if (firstLine[index] === delimiter && !quoted) count += 1
    }
    return count
  })
  return counts[0] >= counts[1] ? ';' : ','
}

function parseLocalizedAmount(value: string): number | null {
  const source = value.trim().replace(/[€\s\u00a0]/g, '')
  const parenthesized = source.startsWith('(') && source.endsWith(')')
  const trimmed = source.replace(/[()]/g, '')
  if (!trimmed) return null
  const sign = trimmed.startsWith('-') || parenthesized ? -1 : 1
  const unsigned = trimmed.replace(/^[+-]/, '')
  const comma = unsigned.lastIndexOf(',')
  const dot = unsigned.lastIndexOf('.')
  let normalized = unsigned
  if (comma >= 0 && dot >= 0) {
    const decimalIndex = Math.max(comma, dot)
    normalized = `${unsigned.slice(0, decimalIndex).replace(/[.,]/g, '')}.${unsigned.slice(decimalIndex + 1)}`
  } else if (comma >= 0 || dot >= 0) {
    const separatorIndex = Math.max(comma, dot)
    const digitsAfter = unsigned.length - separatorIndex - 1
    normalized = digitsAfter > 0 && digitsAfter <= 2
      ? `${unsigned.slice(0, separatorIndex).replace(/[.,]/g, '')}.${unsigned.slice(separatorIndex + 1)}`
      : unsigned.replace(/[.,]/g, '')
  }
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null
  const amount = Number(normalized) * sign
  return Number.isFinite(amount) ? amount : null
}

function normalizeBankDate(value: string): string | null {
  const trimmed = value.trim()
  const italian = trimmed.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/)
  const compact = trimmed.match(/^(\d{4})(\d{2})(\d{2})/)
  const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/)
  const candidate = italian
    ? `${italian[3]}-${italian[2].padStart(2, '0')}-${italian[1].padStart(2, '0')}`
    : compact || iso
      ? `${(compact || iso)![1]}-${(compact || iso)![2]}-${(compact || iso)![3]}`
      : ''
  return isValidDate(candidate) ? candidate : null
}

function normalizeHeader(value: string): string {
  return value.trim().toLocaleLowerCase('it').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

function findHeader(headers: string[], aliases: string[]): number {
  return headers.findIndex((header) => aliases.some((alias) => header === normalizeHeader(alias)))
}

function ofxValue(block: string, tag: string): string {
  return block.match(new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i'))?.[1]?.trim() || ''
}

function isBankAccount(account: string): boolean {
  return /\bbanca\b|\bbank\b|cassa|liquidit|conto corrente/i.test(account)
}

function normalizeText(value: string): string {
  return value.trim().toLocaleLowerCase('it').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

function parseDate(value: string): Date {
  if (!isValidDate(value)) throw new Error(`Data contabile non valida: ${value}.`)
  return new Date(`${value}T00:00:00.000Z`)
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function daysBetween(left: Date, right: Date): number {
  return Math.round((left.getTime() - right.getTime()) / 86_400_000)
}
