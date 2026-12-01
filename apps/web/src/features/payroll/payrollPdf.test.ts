import { readFile } from 'node:fs/promises'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { calculatePayslip, type WorkerProfile } from '../../domain/payroll'
import { defaultCompanyProfile } from '../../stores/profileStore'
import { createPayrollAccountingPdf } from './payrollAccountingPdf'
import { createPayslipPdf, payslipPdfToBase64 } from './payslipPdf'
import templateUrl from './template/cedolino-template.pdf?url'

const employee: WorkerProfile = {
  id: 'employee-1',
  workerType: 'subordinate',
  nome: 'Mario',
  cognome: 'Rossi',
  codiceFiscale: 'RSSMRA80A01H501U',
  mensilita: 13,
  pagaBaseMensile: 2_000,
  aliquotaInpsDipendente: 9.19,
  aliquotaInpsAzienda: 29,
  aliquotaInailAzienda: 1,
  tfrDestination: 'company',
}

describe('PDF paghe', () => {
  let templateBytes: Uint8Array

  beforeEach(async () => {
    templateBytes = Uint8Array.from(await readFile(new URL('./template/cedolino-template.pdf', import.meta.url)))
    vi.stubGlobal('fetch', vi.fn(async () => new Response(Uint8Array.from(templateBytes))))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('compila il template vettoriale generando un PDF A4 non vuoto di una pagina', async () => {
    const payslip = calculatePayslip(employee, 2026, 11)
    const bytes = await createPayslipPdf(payslip, employee, defaultCompanyProfile)
    const pdf = await PDFDocument.load(bytes)
    expect(fetch).toHaveBeenCalledWith(templateUrl)
    expect(pdf.getPageCount()).toBe(1)
    expect(pdf.getPage(0).getWidth()).toBeCloseTo(595.28)
    expect(bytes.byteLength).toBeGreaterThan(templateBytes.byteLength)
    expect(atob(await payslipPdfToBase64(payslip, employee, defaultCompanyProfile)).slice(0, 5)).toBe('%PDF-')
  })

  it('aggiunge il frontespizio solo se abilitato', async () => {
    const payslip = calculatePayslip(employee, 2026, 11)
    const bytes = await createPayslipPdf(payslip, employee, {
      ...defaultCompanyProfile,
      frontespizioIndirizzo: true,
    })
    const pdf = await PDFDocument.load(bytes)
    expect(pdf.getPageCount()).toBe(2)
  })

  it('gestisce campi vuoti e testi lunghi senza alterare pagina o griglia', async () => {
    const payslip = calculatePayslip({ ...employee, nome: 'Nome '.repeat(100), cognome: 'Cognome '.repeat(100) }, 2026, 11)
    const bytes = await createPayslipPdf(payslip, {
      ...employee,
      nome: 'Nome '.repeat(100),
      cognome: 'Cognome '.repeat(100),
      qualifica: 'Qualifica molto lunga '.repeat(50),
    }, {
      ...defaultCompanyProfile,
      ragioneSociale: 'Ragione sociale estremamente lunga '.repeat(40),
      indirizzo: 'Via con indirizzo molto lungo '.repeat(30),
      codiceAzienda: '',
    })
    const pdf = await PDFDocument.load(bytes)
    expect(pdf.getPageCount()).toBe(1)
    expect(bytes.byteLength).toBeGreaterThan(templateBytes.byteLength)
  })

  it('segnala esplicitamente se il template non può essere caricato', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })))
    await expect(createPayslipPdf(calculatePayslip(employee, 2026, 11), employee, defaultCompanyProfile))
      .rejects.toThrow('Impossibile caricare il template cedolino (404).')
  })

  it('genera il prospetto contabile e verifica le scritture bilanciate', () => {
    const occasional: WorkerProfile = {
      id: 'occasional-1',
      workerType: 'occasional',
      nome: 'Anna',
      cognome: 'Bianchi',
      codiceFiscale: 'BNNANN90A41A001X',
      mensilita: 13,
    }
    const sports: WorkerProfile = {
      id: 'sports-1',
      workerType: 'sports',
      nome: 'Luca',
      cognome: 'Verdi',
      codiceFiscale: 'VRDLCU85A01A001X',
      mensilita: 13,
    }
    const payslips = [
      calculatePayslip(employee, 2026, 11),
      calculatePayslip(occasional, 2026, 11, { compensoLordo: 1_000 }, { annualCumulativeBefore: 4_800 }),
      calculatePayslip(sports, 2026, 11, { compensoLordo: 2_000 }, { annualCumulativeBefore: 15_000 }),
    ]
    const pdf = createPayrollAccountingPdf(payslips, [employee, occasional, sports], defaultCompanyProfile, 2026, 11)
    expect(pdf.getNumberOfPages()).toBeGreaterThan(0)
    expect(pdf.output()).toContain('%PDF-')
  })
})
