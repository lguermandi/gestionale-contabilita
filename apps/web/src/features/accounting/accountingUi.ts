import type { AccountNature } from '../../domain/accountingControls'
import type { ChartOfAccount } from '../../api/ledgerApi'

export const inputClass = 'min-h-10 w-full border border-stone-300 bg-white px-3 text-sm focus:border-emerald-700 focus:outline-none'
export const formatEuro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' })
export const formatNumber = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function createAccountingId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16)
    return (character === 'x' ? random : (random & 0x3) | 0x8).toString(16)
  })
}

export function parseItalianAmount(value: string): number | null {
  const source = value.trim().replace(/[€\s\u00a0]/g, '')
  if (!source) return null
  const comma = source.lastIndexOf(',')
  const dot = source.lastIndexOf('.')
  let normalized = source
  if (comma >= 0 && dot >= 0) {
    const decimalIndex = Math.max(comma, dot)
    normalized = `${source.slice(0, decimalIndex).replace(/[.,]/g, '')}.${source.slice(decimalIndex + 1)}`
  } else if (comma >= 0) {
    normalized = `${source.slice(0, comma).replace(/\./g, '')}.${source.slice(comma + 1)}`
  }
  const parsed = Number(normalized)
  return Number.isFinite(parsed) ? parsed : null
}

export function classifyChartAccountType(value: string): AccountNature | null {
  const type = value.toLocaleLowerCase('it').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  if (type.includes('attivit')) return 'asset'
  if (type.includes('passivit') || type.includes('debito')) return 'liability'
  if (type.includes('patrimonio') || type.includes('capitale')) return 'equity'
  if (type.includes('ricav')) return 'revenue'
  if (type.includes('cost')) return 'cost'
  return null
}

export function chartAccountNatures(accounts: ChartOfAccount[]): Record<string, AccountNature> {
  return accounts.reduce<Record<string, AccountNature>>((result, account) => {
    const nature = classifyChartAccountType(account.tipo)
    if (nature) result[account.descrizione] = nature
    return result
  }, {})
}

export function formatDateItalian(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00.000Z`)
  return Number.isNaN(date.getTime())
    ? isoDate
    : new Intl.DateTimeFormat('it-IT', { timeZone: 'UTC' }).format(date)
}
