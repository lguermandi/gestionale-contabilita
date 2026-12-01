import type { PDFDocument as PDFDocumentType, PDFFont, PDFPage } from 'pdf-lib'
import templateUrl from './template/cedolino-template.pdf?url'
import coordinates from './template/cedolino-coordinates.json'
import type { AttendanceInput, PayslipResult, WorkerProfile } from '../../domain/payroll'
import { formatItalianNumber } from '../../domain/payroll'
import type { CompanyProfile } from '../../stores/profileStore'

interface CoordinateField {
  x: number
  y: number
  maxWidth: number
  fontSize: number
  align: string
  bold: boolean
}

interface ColumnCoordinate {
  x: number
  maxWidth: number
  align: string
}

interface PayslipLayout {
  meta: { pageWidth: number; pageHeight: number }
  fields: Record<string, CoordinateField>
  table: {
    firstRowY: number
    rowHeight: number
    maxRows: number
    fontSize: number
    columns: Record<string, ColumnCoordinate>
  }
  rateiRows: Record<string, {
    y: number
    fontSize: number
    columns: Record<string, ColumnCoordinate>
  }>
}

const layout = coordinates as PayslipLayout
const formatter = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 5, maximumFractionDigits: 5 })
const dateFormatter = new Intl.DateTimeFormat('it-IT')

interface VariableRow {
  sogg?: string
  codice?: string
  descrizione: string
  importoBase?: number
  riferimento?: number
  riferimentoKind?: 'quantity' | 'rate'
  unita?: string
  trattenute?: number
  competenze?: number
}

function safeAmount(value: number | undefined) {
  return formatItalianNumber(Math.max(0, value ?? 0), 2)
}

function signedAmount(value: number | undefined) {
  return formatItalianNumber(value ?? 0, 2)
}

function quantity(value: number | undefined) {
  return value === undefined ? '' : formatter.format(Math.max(0, value))
}

function percentage(value: number | undefined) {
  return value === undefined ? '' : formatter.format(Math.max(0, value))
}

function optionalText(value?: string | number | null) {
  return value === undefined || value === null ? '' : String(value).trim()
}

function formatDate(value?: string) {
  if (!value) return ''
  const parsed = new Date(`${value.slice(0, 10)}T00:00:00`)
  return Number.isNaN(parsed.getTime()) ? '' : dateFormatter.format(parsed)
}

function periodName(month: number, year: number) {
  const monthLabel = new Intl.DateTimeFormat('it-IT', { month: 'long' }).format(new Date(year, month - 1, 1))
  return `${monthLabel.charAt(0).toLocaleUpperCase('it-IT')}${monthLabel.slice(1)} ${year}`
}

function safePdfText(value: string) {
  const normalized = value
    .replace(/[’‘]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/×/g, 'x')
    .replace(/€/g, 'EUR')
    .replace(/•/g, '*')
  return Array.from(normalized)
    .map((character) => (character.codePointAt(0) ?? 0) > 0xff ? '?' : character)
    .join('')
}

function drawField(page: PDFPage, regular: PDFFont, bold: PDFFont, field: CoordinateField, value: string) {
  const content = safePdfText(value)
  if (!content) return

  const font = field.bold ? bold : regular
  const minSize = Math.max(5, field.fontSize - 1.8)
  let size = field.fontSize
  while (size > minSize && font.widthOfTextAtSize(content, size) > field.maxWidth) {
    size = Math.max(minSize, size - 0.2)
  }

  let rendered = content
  if (font.widthOfTextAtSize(rendered, size) > field.maxWidth) {
    const ellipsis = '...'
    let prefix = rendered
    while (prefix && font.widthOfTextAtSize(`${prefix}${ellipsis}`, size) > field.maxWidth) {
      prefix = prefix.slice(0, -1)
    }
    rendered = prefix ? `${prefix}${ellipsis}` : ''
  }
  if (!rendered) return

  const textWidth = font.widthOfTextAtSize(rendered, size)
  const x = field.align === 'right'
    ? field.x - textWidth
    : field.align === 'center'
      ? field.x - textWidth / 2
      : field.x
  page.drawText(rendered, { x, y: field.y, size, font })
}

function drawColumn(
  page: PDFPage,
  regular: PDFFont,
  bold: PDFFont,
  column: ColumnCoordinate,
  y: number,
  fontSize: number,
  value: string,
) {
  drawField(page, regular, bold, { ...column, y, fontSize, bold: false }, value)
}

function createVariableRows(payslip: PayslipResult, worker: WorkerProfile, attendance: AttendanceInput): VariableRow[] {
  if (payslip.workerType !== 'subordinate') {
    return [
      { codice: 'COMP01', descrizione: 'Compenso lordo', importoBase: payslip.competenze, competenze: payslip.competenze },
      ...(payslip.workerType === 'occasional'
        ? [{ codice: 'F1040', descrizione: 'Ritenuta d’acconto', riferimento: worker.ritenutaAccontoPercent ?? 20, riferimentoKind: 'rate' as const, unita: '%', trattenute: payslip.ritenutaAcconto }]
        : [{ codice: 'F02000', descrizione: 'IRPEF sportivi oltre soglia', trattenute: payslip.irpefSports }]),
      ...(payslip.inpsGestioneSeparataDipendente > 0
        ? [{
          codice: 'Z00875',
          descrizione: 'INPS Gestione Separata a carico collaboratore',
          importoBase: payslip.imponibileInps,
          riferimento: worker.aliquotaGestioneSeparata ?? worker.aliquotaInpsSportivi ?? 33.72,
          riferimentoKind: 'rate' as const,
          unita: '%',
          trattenute: payslip.inpsGestioneSeparataDipendente,
        }]
        : []),
      ...(payslip.marcaDaBollo > 0
        ? [{ codice: 'BOLLO', descrizione: 'Imposta di bollo', trattenute: payslip.marcaDaBollo }]
        : []),
      {
        codice: 'ANN01',
        descrizione: 'Progressivo compensi annuo',
        importoBase: payslip.annualCumulativeAfter,
        riferimento: payslip.workerType === 'sports' ? 15_000 : 5_000,
        riferimentoKind: 'quantity',
        unita: 'EUR',
      },
    ]
  }

  const ordinary = Math.max(0, payslip.competenze - payslip.details.straordinario - payslip.details.festivita
    - payslip.details.ferie - payslip.details.rol - payslip.details.malattia)
  const employeeInpsRate = worker.aliquotaInpsDipendente
    ?? (worker.contractType?.toLowerCase().includes('apprend') ? 5.84 : 9.19)
  const rows: VariableRow[] = [
    {
      codice: 'Z00001',
      descrizione: 'Retribuzione ordinaria',
      importoBase: ordinary,
      riferimento: attendance.oreOrdinarie,
      riferimentoKind: 'quantity',
      unita: 'ORE',
      competenze: ordinary,
    },
    {
      codice: '001119',
      descrizione: 'Maggiorazioni / straordinari',
      importoBase: payslip.details.straordinario,
      riferimento: attendance.oreStraordinario,
      riferimentoKind: 'quantity',
      unita: 'ORE',
      competenze: payslip.details.straordinario,
    },
    ...(payslip.details.festivita > 0
      ? [{
        codice: 'Z00010',
        descrizione: 'Festività',
        importoBase: payslip.details.festivita,
        riferimento: attendance.oreFestivita,
        riferimentoKind: 'quantity' as const,
        unita: 'ORE',
        competenze: payslip.details.festivita,
      }]
      : []),
    ...(payslip.details.ferie > 0
      ? [{
        codice: 'Z51009',
        descrizione: 'Ferie',
        importoBase: payslip.details.ferie,
        riferimento: attendance.oreFerie,
        riferimentoKind: 'quantity' as const,
        unita: 'ORE',
        competenze: payslip.details.ferie,
      }]
      : []),
    ...(payslip.details.rol > 0
      ? [{
        codice: 'Z51010',
        descrizione: 'Permessi ROL',
        importoBase: payslip.details.rol,
        riferimento: attendance.oreRol,
        riferimentoKind: 'quantity' as const,
        unita: 'ORE',
        competenze: payslip.details.rol,
      }]
      : []),
    ...(payslip.details.malattia > 0
      ? [{
        codice: 'MAL01',
        descrizione: 'Assenza / malattia retribuita',
        importoBase: payslip.details.malattia,
        riferimento: attendance.oreMalattia,
        riferimentoKind: 'quantity' as const,
        unita: 'ORE',
        competenze: payslip.details.malattia,
      }]
      : []),
    {
      codice: 'Z00875',
      descrizione: 'Contributi IVS / INPS lavoratore',
      importoBase: payslip.imponibileInps,
      riferimento: employeeInpsRate,
      riferimentoKind: 'rate',
      unita: '%',
      trattenute: payslip.inpsDipendente,
    },
    {
      codice: 'F02000',
      descrizione: 'Imponibile IRPEF del mese',
      importoBase: payslip.imponibileIrpef,
    },
    { codice: 'F02010', descrizione: 'IRPEF lorda', importoBase: payslip.irpefLordo },
    { codice: 'F02500', descrizione: 'Detrazioni lavoro dipendente', competenze: payslip.detrazioni },
    { codice: 'F03020', descrizione: 'Ritenute IRPEF nette', trattenute: payslip.irpefNetta },
    ...(payslip.addizionaleRegionale > 0
      ? [{ codice: 'F03110', descrizione: 'Addizionale regionale', trattenute: payslip.addizionaleRegionale }]
      : []),
    ...(payslip.addizionaleComunale > 0
      ? [{ codice: 'F03120', descrizione: 'Addizionale comunale', trattenute: payslip.addizionaleComunale }]
      : []),
    ...(payslip.pensionFundWorkerContribution > 0
      ? [{ codice: 'FONDO', descrizione: `Contributo dipendente ${worker.fondoPensioneNome || 'Fondo Pensione'}`, trattenute: payslip.pensionFundWorkerContribution }]
      : []),
    { codice: 'TFR01', descrizione: 'Retribuzione utile T.F.R.', importoBase: payslip.competenze },
    { codice: 'TFR02', descrizione: 'Quota T.F.R. del mese', competenze: payslip.tfrQuotaMese },
    { codice: 'INAIL', descrizione: 'Imponibile INAIL', importoBase: payslip.imponibileInps },
  ]
  return rows
}

function drawTable(page: PDFPage, regular: PDFFont, bold: PDFFont, payslip: PayslipResult, worker: WorkerProfile, attendance: AttendanceInput) {
  const rows = createVariableRows(payslip, worker, attendance)
  const columns = layout.table.columns
  rows.slice(0, layout.table.maxRows).forEach((row, index) => {
    const y = layout.table.firstRowY - index * layout.table.rowHeight
    const reference = row.riferimento === undefined
      ? ''
      : row.riferimentoKind === 'rate'
        ? percentage(row.riferimento)
        : quantity(row.riferimento)
    drawColumn(page, regular, bold, columns.sogg, y, layout.table.fontSize, row.sogg ?? '')
    drawColumn(page, regular, bold, columns.codice, y, layout.table.fontSize, row.codice ?? '')
    drawColumn(page, regular, bold, columns.descrizione, y, layout.table.fontSize, row.descrizione)
    drawColumn(page, regular, bold, columns.importoBase, y, layout.table.fontSize, row.importoBase === undefined ? '' : safeAmount(row.importoBase))
    drawColumn(page, regular, bold, columns.riferimento, y, layout.table.fontSize, reference)
    drawColumn(page, regular, bold, columns.unita, y, layout.table.fontSize, row.unita ?? '')
    drawColumn(page, regular, bold, columns.trattenute, y, layout.table.fontSize, row.trattenute === undefined ? '' : safeAmount(row.trattenute))
    drawColumn(page, regular, bold, columns.competenze, y, layout.table.fontSize, row.competenze === undefined ? '' : safeAmount(row.competenze))
  })
}

function drawRateiRows(page: PDFPage, regular: PDFFont, bold: PDFFont, payslip: PayslipResult) {
  const rows = {
    ferie: payslip.progressivi.ferie,
    permessi: payslip.progressivi.rol,
    exFestivita: undefined,
  }
  Object.entries(rows).forEach(([name, progress]) => {
    const rowLayout = layout.rateiRows[name]
    if (!rowLayout) return
    const values = progress ? {
      residuoAp: progress.ap,
      maturato: progress.maturati,
      goduto: progress.goduti,
      saldo: progress.ap + progress.maturati - progress.goduti,
      unita: 'ORE',
    } : {
      residuoAp: undefined,
      maturato: undefined,
      goduto: undefined,
      saldo: undefined,
      unita: 'ORE',
    }
    for (const [key, column] of Object.entries(rowLayout.columns)) {
      const value = values[key as keyof typeof values]
      drawColumn(
        page,
        regular,
        bold,
        column,
        rowLayout.y,
        rowLayout.fontSize,
        key === 'unita' ? values.unita : typeof value === 'number' ? quantity(value) : '',
      )
    }
  })
}

function createFieldValues(
  payslip: PayslipResult,
  worker: WorkerProfile,
  company: CompanyProfile,
  attendance: AttendanceInput,
  pageNumber: number,
) {
  const currentDate = dateFormatter.format(new Date())
  const companyAddress = (company.indirizzo || '').split(/\r?\n/)
  const locality = [company.cap, company.comune, company.provincia].filter(Boolean).join(' ')
  const monthlyDeductions = payslip.workerType === 'subordinate'
    ? payslip.inpsDipendente + payslip.irpefNetta + payslip.addizionaleRegionale + payslip.addizionaleComunale + payslip.pensionFundWorkerContribution
    : payslip.ritenutaAcconto + payslip.irpefSports + payslip.marcaDaBollo + payslip.inpsGestioneSeparataDipendente
  const hourlyRate = worker.pagaBaseOraria
    ?? ((worker.pagaBaseMensile ?? ((worker.ral ?? 0) / 12)) / ((worker.oreSettimanaliContrattuali ?? 40) * 52 / 12))
  const dailyRate = (worker.pagaBaseMensile ?? ((worker.ral ?? 0) / 12)) / 26
  const bankCoordinates = [
    worker.abi ? `ABI ${worker.abi}` : '',
    worker.cab ? `CAB ${worker.cab}` : '',
    worker.contoCorrente ? `C/C ${worker.contoCorrente}` : '',
  ].filter(Boolean).join(' ')
  const fundNotice = worker.fondoPensioneNome
    ? `Fondo pensione: ${worker.fondoPensioneNome}; quota dipendente ${safeAmount(payslip.pensionFundWorkerContribution)} EUR, quota azienda ${safeAmount(payslip.pensionFundEmployerContribution)} EUR.`
    : ''
  const notes = [attendance.note, worker.mansione ? `Mansione: ${worker.mansione}.` : ''].filter(Boolean)

  return {
    'azienda.codice': optionalText(company.codiceAzienda),
    'azienda.ragioneSociale': optionalText(company.ragioneSociale),
    'azienda.indirizzoRiga1': optionalText(companyAddress[0]),
    'azienda.indirizzoRiga2': optionalText(companyAddress.slice(1).join(' ') || locality),
    'azienda.codiceFiscale': [company.codiceFiscale, company.partitaIva].filter(Boolean).join(' / '),
    'azienda.posizioneInps': optionalText(company.posizioneInps),
    'azienda.patInail': optionalText(company.patInail),
    'azienda.unitaLocale': optionalText(company.unitaLocale || company.filiale),
    'azienda.centroDiCosto': optionalText(company.centroDiCosto),
    'azienda.ccnl': optionalText(worker.ccnl),
    'documento.tipologia': payslip.workerType === 'subordinate' ? 'Lavoro Dipendente' : payslip.workerType === 'sports' ? 'Collaboratore Sportivo' : 'Prestazione Occasionale',
    'documento.numero': `PAY-${payslip.year}-${String(payslip.month).padStart(2, '0')}-${worker.codiceDipendente || worker.id}`,
    'documento.dataElaborazione': currentDate,
    'documento.foglio': `${pageNumber} di ${pageNumber}`,
    'documento.periodoRetribuzione': periodName(payslip.month, payslip.year),
    'dipendente.codice': optionalText(worker.codiceDipendente),
    'dipendente.cognomeNome': `${worker.cognome} ${worker.nome}`.trim(),
    'dipendente.codiceFiscale': optionalText(worker.codiceFiscale),
    'dipendente.matricola': optionalText(worker.matricola),
    'dipendente.dataNascita': formatDate(worker.dataNascita),
    'dipendente.dataAssunzione': formatDate(worker.dataAssunzione),
    'dipendente.dataCessazione': formatDate(worker.dataFineRapporto),
    'dipendente.qualifica': optionalText(worker.qualifica),
    'dipendente.livello': optionalText(worker.livello),
    'dipendente.tipoContratto': optionalText(worker.contractType ?? (payslip.workerType === 'occasional' ? 'Prest. occasionale' : payslip.workerType === 'sports' ? 'Coll. sportivo' : 'Indeterminato')),
    'dipendente.partTimePercent': worker.partTimePercent === undefined ? '' : `${percentage(worker.partTimePercent)}%`,
    'dipendente.mensilita': String(worker.mensilita),
    'presenze.inpsSettimane': attendance.inpsSettimane === undefined ? '' : quantity(attendance.inpsSettimane),
    'presenze.inpsGiorni': attendance.inpsGiorni === undefined ? '' : quantity(attendance.inpsGiorni),
    'presenze.inpsOre': attendance.oreOrdinarie === undefined ? '' : quantity(attendance.oreOrdinarie),
    'presenze.giorniLavorati': attendance.giorniLavorati === undefined ? '' : quantity(attendance.giorniLavorati),
    'presenze.oreOrdinarie': attendance.oreOrdinarie === undefined ? '' : quantity(attendance.oreOrdinarie),
    'presenze.oreStraordinarie': attendance.oreStraordinario === undefined ? '' : quantity(attendance.oreStraordinario),
    'presenze.oreAssenze': attendance.oreAssenze === undefined ? '' : quantity(attendance.oreAssenze),
    'presenze.giorniDetrazioni': attendance.giorniDetrazioni === undefined ? '' : quantity(attendance.giorniDetrazioni),
    'dipendente.mansione': optionalText(worker.mansione),
    'dipendente.prossimoScatto': formatDate(worker.prossimoScatto),
    'elementi.pagaBase': safeAmount(payslip.details.pagaBase),
    'elementi.contingenza': safeAmount(payslip.details.contingenza),
    'elementi.scatti': safeAmount(payslip.details.scattiAnzianita),
    'elementi.superminimo': safeAmount(payslip.details.superminimo),
    'elementi.edr': '',
    'elementi.altriElementi': '',
    'elementi.quotaGiornaliera': dailyRate > 0 ? safeAmount(dailyRate) : '',
    'elementi.quotaOraria': hourlyRate > 0 ? safeAmount(hourlyRate) : '',
    'elementi.totale': safeAmount(payslip.retribuzioneFissa || payslip.competenze),
    'elementi.baseUnita': hourlyRate > 0 ? 'Paga oraria' : 'Mensile',
    'progressivi.imponibileInps': '',
    'progressivi.imponibileInail': '',
    'progressivi.imponibileIrpef': '',
    'progressivi.irpefPagata': '',
    'progressivi.addizRegionale': '',
    'progressivi.addizComunale': '',
    'tfr.fondo3112': worker.tfrProgressivo === undefined ? '' : safeAmount(worker.tfrProgressivo),
    'tfr.rivalutazione': '',
    'tfr.impostaRiv': '',
    'tfr.quotaAnno': '',
    'tfr.tfrAFondi': '',
    'tfr.anticipiSaldo': '',
    'totali.competenze': safeAmount(payslip.competenze),
    'totali.trattenute': safeAmount(monthlyDeductions),
    'totali.arrotondamento': signedAmount(payslip.arrotondamento),
    'totali.nettoDelMese': safeAmount(payslip.netto),
    'comunicazioni.riga1': fundNotice,
    'comunicazioni.riga2': notes[0] ?? '',
    'comunicazioni.riga3': notes[1] ?? (payslip.workerType === 'occasional' || payslip.workerType === 'sports'
      ? `Progressivo annuo compensi: ${safeAmount(payslip.annualCumulativeAfter)} EUR.`
      : ''),
    'pagamento.banca': optionalText(worker.nomeBanca),
    'pagamento.iban': optionalText(worker.iban),
    'pagamento.dettagli': bankCoordinates,
    'footer.notaSinistra': 'Prospetto paga elaborato sulla base dei dati disponibili.',
    'footer.notaDestra': `ID: PAY-${payslip.year}-${String(payslip.month).padStart(2, '0')}-${worker.codiceDipendente || worker.id}`,
  }
}

function drawAddressCover(document: PDFDocumentType, regular: PDFFont, bold: PDFFont, worker: WorkerProfile, company: CompanyProfile) {
  const page = document.insertPage(0, [layout.meta.pageWidth, layout.meta.pageHeight])
  page.drawText(safePdfText(company.ragioneSociale || 'Datore di lavoro'), {
    x: 25,
    y: layout.meta.pageHeight - 55,
    size: 10,
    font: bold,
  })
  const senderAddress = [company.indirizzo, [company.cap, company.comune, company.provincia].filter(Boolean).join(' ')]
    .filter((line): line is string => Boolean(line))
  senderAddress.forEach((line, index) => page.drawText(safePdfText(line), {
    x: 25,
    y: layout.meta.pageHeight - 72 - index * 12,
    size: 8,
    font: regular,
  }))
  const recipient = [
    `${worker.cognome} ${worker.nome}`,
    worker.indirizzo,
    [worker.cap, worker.comune, worker.provincia].filter(Boolean).join(' '),
  ].filter((line): line is string => Boolean(line))
  recipient.forEach((line, index) => page.drawText(safePdfText(line), {
    x: 300,
    y: 410 - index * 14,
    size: index === 0 ? 10 : 8,
    font: index === 0 ? bold : regular,
  }))
}

export async function createPayslipPdf(
  payslip: PayslipResult,
  worker: WorkerProfile,
  company: CompanyProfile,
  attendance: AttendanceInput = {},
) {
  const { PDFDocument, StandardFonts } = await import('pdf-lib')
  const response = await fetch(templateUrl)
  if (!response.ok) throw new Error(`Impossibile caricare il template cedolino (${response.status}).`)
  const document = await PDFDocument.load(await response.arrayBuffer())
  if (document.getPageCount() !== 1) throw new Error('Il template cedolino deve contenere una sola pagina.')

  const regular = await document.embedFont(StandardFonts.Helvetica)
  const bold = await document.embedFont(StandardFonts.HelveticaBold)
  const includeCover = Boolean(company.frontespizioIndirizzo)
  if (includeCover) drawAddressCover(document, regular, bold, worker, company)
  const page = document.getPage(includeCover ? 1 : 0)
  const fieldValues: Record<string, string> = createFieldValues(payslip, worker, company, attendance, includeCover ? 2 : 1)

  Object.entries(layout.fields).forEach(([key, field]) => {
    drawField(page, regular, bold, field, fieldValues[key] ?? '')
  })
  drawTable(page, regular, bold, payslip, worker, attendance)
  drawRateiRows(page, regular, bold, payslip)
  return document.save()
}

function downloadBytes(bytes: Uint8Array, fileName: string) {
  const blob = new Blob([Uint8Array.from(bytes).buffer], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const link = window.document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  URL.revokeObjectURL(url)
}

export async function downloadPayslipPdf(
  payslip: PayslipResult,
  worker: WorkerProfile,
  company: CompanyProfile,
  attendance: AttendanceInput = {},
) {
  const name = `${worker.cognome}_${worker.nome}`.replace(/\s+/g, '_')
  const bytes = await createPayslipPdf(payslip, worker, company, attendance)
  downloadBytes(bytes, `Cedolino_${payslip.year}-${String(payslip.month).padStart(2, '0')}_${name}.pdf`)
}

export async function payslipPdfToBase64(
  payslip: PayslipResult,
  worker: WorkerProfile,
  company: CompanyProfile,
  attendance: AttendanceInput = {},
) {
  const bytes = await createPayslipPdf(payslip, worker, company, attendance)
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
  }
  return btoa(binary)
}
