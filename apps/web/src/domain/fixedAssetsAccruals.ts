import type { LedgerMovement } from './accounting'

export type FixedAssetStatus = 'attivo' | 'dismesso'
export type FirstYearDepreciation = '50_percento' | 'pro_rata' | 'intera'

export interface DepreciableAsset {
  id: string
  descrizione: string
  dataAcquisto: string
  costoStorico: number
  aliquotaAnnua?: number
  anniAmmortamento?: number
  riduzionePrimoAnno?: FirstYearDepreciation
  contoCespite: string
  contoFondoAmmortamento: string
  contoCostoAmmortamento: string
  stato: FixedAssetStatus
  dataDismissione?: string
}

export interface DepreciationYear {
  esercizio: number
  quota: number
  fondoAmmortamento: number
  valoreNetto: number
}

export type AccrualType = 'risconto_attivo' | 'risconto_passivo' | 'rateo_attivo' | 'rateo_passivo'

export interface AccrualItem {
  id: string
  descrizione: string
  tipo: AccrualType
  importo: number
  contoEconomico: string
  contoPatrimoniale: string
  dataInizioCompetenza: string
  dataFineCompetenza: string
}

export interface AccrualAdjustment {
  esercizio: number
  dataAssestamento: string
  dataStorno: string
  giorniPeriodo: number
  giorniEsercizio: number
  quotaEsercizio: number
  importoAssestamento: number
  scrittura: LedgerMovement[]
  storno: LedgerMovement[]
}

const cents = (amount: number) => Math.round((amount + Number.EPSILON) * 100)
const euro = (amount: number) => Number((amount / 100).toFixed(2))

export function calculateDepreciationSchedule(asset: DepreciableAsset, throughYear: number): DepreciationYear[] {
  validateAsset(asset)
  if (!Number.isInteger(throughYear) || throughYear < 1) throw new Error('Indica un esercizio valido.')
  const purchase = parseIsoDate(asset.dataAcquisto)
  const firstYear = purchase.getUTCFullYear()
  const disposal = asset.dataDismissione ? parseIsoDate(asset.dataDismissione) : null
  if (disposal && disposal < purchase) throw new Error('La data di dismissione non può precedere l’acquisto.')
  if (firstYear > throughYear) return []

  const annualQuota = asset.aliquotaAnnua !== undefined
    ? Math.round(cents(asset.costoStorico) * asset.aliquotaAnnua / 100)
    : Math.round(cents(asset.costoStorico) / asset.anniAmmortamento!)
  const firstYearMode = asset.riduzionePrimoAnno ?? '50_percento'
  const assetCost = cents(asset.costoStorico)
  const schedule: DepreciationYear[] = []
  let accumulated = 0
  const lastYear = Math.min(throughYear, disposal?.getUTCFullYear() ?? throughYear)

  for (let year = firstYear; year <= lastYear && accumulated < assetCost; year += 1) {
    if (asset.stato === 'dismesso' && !disposal) break
    const daysInYear = daysInCalendarYear(year)
    const from = year === firstYear ? purchase : new Date(Date.UTC(year, 0, 1))
    const to = disposal && disposal.getUTCFullYear() === year
      ? disposal
      : new Date(Date.UTC(year, 11, 31))
    if (to < from) break
    const daysOwned = daysInclusive(from, to)
    const firstYearFactor = year === firstYear
      ? firstYearMode === '50_percento' ? 0.5
        : firstYearMode === 'pro_rata' ? daysOwned / daysInYear
          : 1
      : 1
    const disposalFactor = disposal && disposal.getUTCFullYear() === year && year !== firstYear
      ? daysOwned / daysInYear
      : 1
    const remaining = assetCost - accumulated
    const quotaCents = Math.min(
      remaining,
      Math.max(0, Math.round(annualQuota * firstYearFactor * disposalFactor)),
    )
    accumulated += quotaCents
    schedule.push({
      esercizio: year,
      quota: euro(quotaCents),
      fondoAmmortamento: euro(accumulated),
      valoreNetto: euro(assetCost - accumulated),
    })
  }
  return schedule
}

export function buildDepreciationPosting(asset: DepreciableAsset, year: number, quota?: number): LedgerMovement[] {
  validateAsset(asset)
  if (!Number.isInteger(year) || year < 1) throw new Error('Indica un esercizio valido.')
  if (quota !== undefined && (!Number.isFinite(quota) || quota < 0)) {
    throw new Error('La quota di ammortamento deve essere non negativa.')
  }
  const calculatedQuota = quota ?? calculateDepreciationSchedule(asset, year)
    .find((item) => item.esercizio === year)?.quota ?? 0
  const amount = cents(calculatedQuota)
  if (amount <= 0) return []
  if (!asset.contoFondoAmmortamento.trim() || !asset.contoCostoAmmortamento.trim()) {
    throw new Error('Configura il fondo ammortamento e il conto costo ammortamento.')
  }
  const description = `Ammortamento ${asset.descrizione} esercizio ${year}`.slice(0, 200)
  return [
    { conto: asset.contoCostoAmmortamento, descrizione: description, gestione: '', dare: euro(amount), avere: 0 },
    { conto: asset.contoFondoAmmortamento, descrizione: description, gestione: '', dare: 0, avere: euro(amount) },
  ]
}

export function calculateAccrualAdjustment(item: AccrualItem, year: number): AccrualAdjustment {
  validateAccrual(item)
  if (!Number.isInteger(year) || year < 1) throw new Error('Indica un esercizio valido.')
  const start = parseIsoDate(item.dataInizioCompetenza)
  const end = parseIsoDate(item.dataFineCompetenza)
  if (end < start) throw new Error('La fine competenza non può precedere l’inizio.')

  const periodDays = daysInclusive(start, end)
  const yearStart = new Date(Date.UTC(year, 0, 1))
  const yearEnd = new Date(Date.UTC(year, 11, 31))
  const overlapStart = start > yearStart ? start : yearStart
  const overlapEnd = end < yearEnd ? end : yearEnd
  const exerciseDays = overlapEnd < overlapStart ? 0 : daysInclusive(overlapStart, overlapEnd)
  const amountCents = cents(item.importo)
  const exerciseAmountCents = Math.min(
    amountCents,
    Math.round(amountCents * exerciseDays / periodDays),
  )
  const isDeferral = item.tipo === 'risconto_attivo' || item.tipo === 'risconto_passivo'
  const daysAfterExercise = end <= yearEnd
    ? 0
    : daysInclusive(start > yearEnd ? start : new Date(yearEnd.getTime() + 86_400_000), end)
  const adjustmentCents = isDeferral
    ? Math.min(amountCents, Math.round(amountCents * daysAfterExercise / periodDays))
    : exerciseAmountCents

  let debitAccount: string
  let creditAccount: string
  if (item.tipo === 'risconto_attivo' || item.tipo === 'rateo_attivo') {
    debitAccount = item.contoPatrimoniale
    creditAccount = item.contoEconomico
  } else {
    debitAccount = item.contoEconomico
    creditAccount = item.contoPatrimoniale
  }
  const description = `${item.tipo.replace('_', ' ')} ${item.descrizione} ${year}`.slice(0, 200)
  const scrittura: LedgerMovement[] = adjustmentCents > 0
    ? [
      { conto: debitAccount, descrizione: description, gestione: '', dare: euro(adjustmentCents), avere: 0 },
      { conto: creditAccount, descrizione: description, gestione: '', dare: 0, avere: euro(adjustmentCents) },
    ]
    : []

  return {
    esercizio: year,
    dataAssestamento: `${year}-12-31`,
    dataStorno: `${year + 1}-01-01`,
    giorniPeriodo: periodDays,
    giorniEsercizio: exerciseDays,
    quotaEsercizio: euro(exerciseAmountCents),
    importoAssestamento: euro(adjustmentCents),
    scrittura,
    storno: scrittura.length
      ? scrittura.map((movement) => ({ ...movement, dare: movement.avere, avere: movement.dare }))
      : [],
  }
}

function validateAsset(asset: DepreciableAsset): void {
  parseIsoDate(asset.dataAcquisto)
  if (!Number.isFinite(asset.costoStorico) || asset.costoStorico < 0) {
    throw new Error('Il costo storico deve essere un importo non negativo.')
  }
  if (asset.aliquotaAnnua === undefined && asset.anniAmmortamento === undefined) {
    throw new Error('Indica l’aliquota annua o gli anni di ammortamento.')
  }
  if (asset.aliquotaAnnua !== undefined
    && (!Number.isFinite(asset.aliquotaAnnua) || asset.aliquotaAnnua <= 0 || asset.aliquotaAnnua > 100)) {
    throw new Error('L’aliquota annua deve essere compresa tra 0 e 100.')
  }
  if (asset.anniAmmortamento !== undefined
    && (!Number.isInteger(asset.anniAmmortamento) || asset.anniAmmortamento <= 0)) {
    throw new Error('Gli anni di ammortamento devono essere un intero positivo.')
  }
  if (!asset.contoCespite.trim()) throw new Error('Indica il conto del cespite.')
  if (asset.stato === 'dismesso' && !asset.dataDismissione) {
    throw new Error('Indica la data di dismissione del cespite.')
  }
  if (asset.dataDismissione) parseIsoDate(asset.dataDismissione)
}

function validateAccrual(item: AccrualItem): void {
  parseIsoDate(item.dataInizioCompetenza)
  parseIsoDate(item.dataFineCompetenza)
  if (!Number.isFinite(item.importo) || item.importo < 0) {
    throw new Error('L’importo deve essere non negativo.')
  }
  if (!item.contoEconomico.trim() || !item.contoPatrimoniale.trim()) {
    throw new Error('Indica il conto economico e il conto patrimoniale.')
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

function daysInCalendarYear(year: number): number {
  return isLeapYear(year) ? 366 : 365
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
}

function daysInclusive(start: Date, end: Date): number {
  return Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1
}
