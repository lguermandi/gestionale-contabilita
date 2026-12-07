import JSZip from 'jszip'

export interface InvoiceExportZipEntry {
  path: string
  content: string | Uint8Array
  base64?: boolean
}

export type InvoiceExportPeriod = 'quarter' | 'semester' | 'year' | 'custom'

const numberIt = new Intl.NumberFormat('it-IT', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: 'always',
})

export function formatExportNumber(value: number) {
  if (!Number.isFinite(value)) throw new RangeError('Importo non valido nel prospetto di esportazione.')
  return numberIt.format(value)
}

function localDate(year: number, month: number, day: number) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function getInvoiceExportDateRange(
  period: InvoiceExportPeriod,
  year: number,
  quarter: number,
  semester: number,
  customFrom: string,
  customTo: string,
) {
  if (period === 'custom') return { from: customFrom, to: customTo }
  if (period === 'year') return { from: `${year}-01-01`, to: `${year}-12-31` }
  const firstMonth = period === 'quarter' ? (quarter - 1) * 3 + 1 : (semester - 1) * 6 + 1
  const monthCount = period === 'quarter' ? 3 : 6
  const lastDate = new Date(year, firstMonth - 1 + monthCount, 0)
  return {
    from: localDate(year, firstMonth, 1),
    to: localDate(lastDate.getFullYear(), lastDate.getMonth() + 1, lastDate.getDate()),
  }
}

export function createExportCsv(rows: ReadonlyArray<ReadonlyArray<string | number>>) {
  const csv = rows.map((row) => row.map((value) => {
    const raw = typeof value === 'number' ? formatExportNumber(value) : String(value ?? '')
    const safeValue = typeof value === 'number' || !/^[=+\-@]/.test(raw) ? raw : `'${raw}`
    return `"${safeValue.replaceAll('"', '""')}"`
  }).join(';')).join('\r\n')
  return `\uFEFF${csv}`
}

export async function buildInvoiceExportZip(entries: readonly InvoiceExportZipEntry[]) {
  const zip = new JSZip()
  entries.forEach((entry) => {
    if (!entry.path || entry.path.startsWith('/') || entry.path.includes('\\')
      || /^[A-Za-z]:/.test(entry.path) || entry.path.split('/').includes('..')) {
      throw new RangeError('Percorso di file ZIP non valido.')
    }
    zip.file(entry.path, entry.content, entry.base64 ? { base64: true } : undefined)
  })
  return zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  })
}
