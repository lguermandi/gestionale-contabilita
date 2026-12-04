import {
  calculateEmploymentIncomeDeduction,
  calculateIrpefByBrackets,
  formatItalianNumber,
  type PrivateEmploymentTaxConfig,
  type PrivateEmploymentTaxEstimate,
} from './tax'

export interface PrivateTaxReturnInputs {
  altriRedditiImponibili: number
  contributiPrevidenzialiDeducibili: number
  previdenzaComplementare: number
  assegniExConiuge: number
  speseSanitarie: number
  interessiMutuoPrimaCasa: number
  premiAssicurativiAmmessi: number
  speseScuola: number
  numeroStudenti: number
  speseUniversitarieAmmesse: number
  speseFunebri: number
  numeroFunerali: number
  speseSportFigli: number
  numeroFigliSport: number
  speseVeterinarie: number
  speseTrasportoPubblico: number
  speseAsiloNido: number
  numeroFigliAsiloNido: number
  donazioniEts: number
  donazioniOdv: number
  donazioniPartiti: number
  quotaAnnuaBonusEdilizi: number
  altreDetrazioniCalcolate: number
  altreRitenuteEAcconti: number
  numeroFigliACarico: number
}

export interface PrivateTaxReturnLine {
  label: string
  importo: number
}

export interface PrivateTaxReturnCreditLine {
  label: string
  spesaAmmessa: number
  aliquota: number
  importo: number
}

export interface PrivateTaxReturnEstimate {
  redditoComplessivo: number
  deduzioni: PrivateTaxReturnLine[]
  totaleDeduzioni: number
  redditoImponibile: number
  irpefLorda: number
  detrazioneLavoro: number
  detrazioniSpese: PrivateTaxReturnCreditLine[]
  totaleDetrazioniRichieste: number
  detrazioniApplicate: number
  detrazioniNonCapienti: number
  addizionaleRegionale: number
  addizionaleComunale: number
  impostaTotaleStimata: number
  ritenuteEAcconti: number
  saldoStimato: number
  tipoSaldo: 'possibile_rimborso' | 'possibile_versamento' | 'in_pareggio'
  massimaleOneri: number | null
  metodoDonazioni: 'detrazione' | 'deduzione' | 'nessuno'
  avvisi: string[]
}

export const DEFAULT_PRIVATE_TAX_RETURN_INPUTS: PrivateTaxReturnInputs = {
  altriRedditiImponibili: 0,
  contributiPrevidenzialiDeducibili: 0,
  previdenzaComplementare: 0,
  assegniExConiuge: 0,
  speseSanitarie: 0,
  interessiMutuoPrimaCasa: 0,
  premiAssicurativiAmmessi: 0,
  speseScuola: 0,
  numeroStudenti: 0,
  speseUniversitarieAmmesse: 0,
  speseFunebri: 0,
  numeroFunerali: 0,
  speseSportFigli: 0,
  numeroFigliSport: 0,
  speseVeterinarie: 0,
  speseTrasportoPubblico: 0,
  speseAsiloNido: 0,
  numeroFigliAsiloNido: 0,
  donazioniEts: 0,
  donazioniOdv: 0,
  donazioniPartiti: 0,
  quotaAnnuaBonusEdilizi: 0,
  altreDetrazioniCalcolate: 0,
  altreRitenuteEAcconti: 0,
  numeroFigliACarico: 0,
}

interface ExpenseItem extends PrivateTaxReturnCreditLine {
  subjectToAnnualCap: boolean
  incomeSensitive: boolean
}

const roundEuro = (amount: number) => Number((Math.round((amount + Number.EPSILON) * 100) / 100).toFixed(2))
const nonNegative = (amount: number) => Number.isFinite(amount) ? Math.max(0, amount) : 0
const eligibleExpense = (amount: number, cap: number) => Math.min(nonNegative(amount), cap)

function calculateIncomeTax(
  income: number,
  days: number,
  config: PrivateEmploymentTaxConfig,
) {
  const taxableIncome = nonNegative(income)
  const irpefLorda = calculateIrpefByBrackets(taxableIncome, config.scaglioniIrpef)
  const detrazioneLavoro = calculateEmploymentIncomeDeduction(taxableIncome, days, irpefLorda)
  const addizionaleRegionale = roundEuro(taxableIncome * nonNegative(config.aliquotaRegionale) / 100)
  const addizionaleComunale = roundEuro(taxableIncome * nonNegative(config.aliquotaComunale) / 100)
  return {
    irpefLorda,
    detrazioneLavoro,
    addizionaleRegionale,
    addizionaleComunale,
    imposta: roundEuro(Math.max(0, irpefLorda - detrazioneLavoro)
      + addizionaleRegionale + addizionaleComunale),
  }
}

export function calculatePrivateTaxReturn(
  employmentTax: PrivateEmploymentTaxEstimate,
  config: PrivateEmploymentTaxConfig,
  inputs: PrivateTaxReturnInputs,
): PrivateTaxReturnEstimate {
  const redditoComplessivo = roundEuro(employmentTax.redditoLavoro + nonNegative(inputs.altriRedditiImponibili))
  const totalDonation = nonNegative(inputs.donazioniEts) + nonNegative(inputs.donazioniOdv)
  const deduzioneBase = [
    { label: 'Contributi previdenziali e assistenziali deducibili', importo: nonNegative(inputs.contributiPrevidenzialiDeducibili) },
    { label: 'Previdenza complementare (massimo 5.164,57 €)', importo: eligibleExpense(inputs.previdenzaComplementare, 5_164.57) },
    { label: 'Assegni periodici all’ex coniuge (esclusa quota figli)', importo: nonNegative(inputs.assegniExConiuge) },
  ]
  const totaleDeduzioniBase = roundEuro(deduzioneBase.reduce((sum, line) => sum + line.importo, 0))
  const redditoPrimaDonazioni = Math.max(0, redditoComplessivo - totaleDeduzioniBase)
  const taxBeforeDonations = calculateIncomeTax(redditoPrimaDonazioni, config.giorniDetrazione, config).imposta
  const maximumDonationDeduction = Math.max(0, redditoComplessivo * 0.1)
  const donationDeduction = Math.min(totalDonation, maximumDonationDeduction)
  const donationDeductionBenefit = roundEuro(Math.max(0, taxBeforeDonations
    - calculateIncomeTax(redditoPrimaDonazioni - donationDeduction, config.giorniDetrazione, config).imposta))
  const donationTaxCredit = roundEuro(
    eligibleExpense(inputs.donazioniEts, 30_000) * 0.3
    + eligibleExpense(inputs.donazioniOdv, 30_000) * 0.35,
  )
  const useDonationDeduction = totalDonation > 0 && donationDeductionBenefit > donationTaxCredit
  const deductionDonation = useDonationDeduction ? donationDeduction : 0
  const donationMethod: PrivateTaxReturnEstimate['metodoDonazioni'] = totalDonation <= 0
    ? 'nessuno'
    : useDonationDeduction ? 'deduzione' : 'detrazione'
  const deduzioni = [
    ...deduzioneBase,
    ...(deductionDonation > 0
      ? [{ label: 'Erogazioni liberali ETS/ODV deducibili (limite 10%)', importo: roundEuro(deductionDonation) }]
      : []),
  ]
  const totaleDeduzioni = roundEuro(deduzioni.reduce((sum, line) => sum + line.importo, 0))
  const redditoImponibile = roundEuro(Math.max(0, redditoComplessivo - totaleDeduzioni))
  const incomeTax = calculateIncomeTax(redditoImponibile, config.giorniDetrazione, config)
  const expenses: ExpenseItem[] = [
    {
      label: 'Spese sanitarie (franchigia 129,11 €)',
      spesaAmmessa: Math.max(0, nonNegative(inputs.speseSanitarie) - 129.11),
      aliquota: 19,
      importo: Math.max(0, nonNegative(inputs.speseSanitarie) - 129.11) * 0.19,
      subjectToAnnualCap: false,
      incomeSensitive: false,
    },
    {
      label: 'Interessi mutuo abitazione principale (limite 4.000 €)',
      spesaAmmessa: eligibleExpense(inputs.interessiMutuoPrimaCasa, 4_000),
      aliquota: 19,
      importo: eligibleExpense(inputs.interessiMutuoPrimaCasa, 4_000) * 0.19,
      subjectToAnnualCap: false,
      incomeSensitive: false,
    },
    {
      label: 'Premi assicurativi ammessi (limite 530 €)',
      spesaAmmessa: eligibleExpense(inputs.premiAssicurativiAmmessi, 530),
      aliquota: 19,
      importo: eligibleExpense(inputs.premiAssicurativiAmmessi, 530) * 0.19,
      subjectToAnnualCap: true,
      incomeSensitive: true,
    },
    {
      label: 'Spese scolastiche (1.000 € per studente)',
      spesaAmmessa: eligibleExpense(inputs.speseScuola, 1_000 * Math.floor(nonNegative(inputs.numeroStudenti))),
      aliquota: 19,
      importo: eligibleExpense(inputs.speseScuola, 1_000 * Math.floor(nonNegative(inputs.numeroStudenti))) * 0.19,
      subjectToAnnualCap: true,
      incomeSensitive: true,
    },
    {
      label: 'Spese universitarie entro i limiti ministeriali',
      spesaAmmessa: nonNegative(inputs.speseUniversitarieAmmesse),
      aliquota: 19,
      importo: nonNegative(inputs.speseUniversitarieAmmesse) * 0.19,
      subjectToAnnualCap: true,
      incomeSensitive: true,
    },
    {
      label: 'Spese funebri (limite 1.550 € per evento)',
      spesaAmmessa: eligibleExpense(inputs.speseFunebri, 1_550 * Math.floor(nonNegative(inputs.numeroFunerali))),
      aliquota: 19,
      importo: eligibleExpense(inputs.speseFunebri, 1_550 * Math.floor(nonNegative(inputs.numeroFunerali))) * 0.19,
      subjectToAnnualCap: true,
      incomeSensitive: true,
    },
    {
      label: 'Attività sportive ragazzi (limite 210 € per ragazzo)',
      spesaAmmessa: eligibleExpense(inputs.speseSportFigli, 210 * Math.floor(nonNegative(inputs.numeroFigliSport))),
      aliquota: 19,
      importo: eligibleExpense(inputs.speseSportFigli, 210 * Math.floor(nonNegative(inputs.numeroFigliSport))) * 0.19,
      subjectToAnnualCap: true,
      incomeSensitive: true,
    },
    {
      label: 'Spese veterinarie (franchigia 129,11 €, limite 550 €)',
      spesaAmmessa: Math.max(0, Math.min(550, nonNegative(inputs.speseVeterinarie)) - 129.11),
      aliquota: 19,
      importo: Math.max(0, Math.min(550, nonNegative(inputs.speseVeterinarie)) - 129.11) * 0.19,
      subjectToAnnualCap: true,
      incomeSensitive: true,
    },
    {
      label: 'Abbonamenti trasporto pubblico (limite 250 €)',
      spesaAmmessa: eligibleExpense(inputs.speseTrasportoPubblico, 250),
      aliquota: 19,
      importo: eligibleExpense(inputs.speseTrasportoPubblico, 250) * 0.19,
      subjectToAnnualCap: true,
      incomeSensitive: true,
    },
    {
      label: 'Spese asilo nido (limite 632 € per figlio)',
      spesaAmmessa: eligibleExpense(inputs.speseAsiloNido, 632 * Math.floor(nonNegative(inputs.numeroFigliAsiloNido))),
      aliquota: 19,
      importo: eligibleExpense(inputs.speseAsiloNido, 632 * Math.floor(nonNegative(inputs.numeroFigliAsiloNido))) * 0.19,
      subjectToAnnualCap: true,
      incomeSensitive: true,
    },
    {
      label: 'Donazioni ETS (detrazione 30%, limite 30.000 €)',
      spesaAmmessa: donationMethod === 'detrazione' ? eligibleExpense(inputs.donazioniEts, 30_000) : 0,
      aliquota: 30,
      importo: donationMethod === 'detrazione' ? eligibleExpense(inputs.donazioniEts, 30_000) * 0.3 : 0,
      subjectToAnnualCap: false,
      incomeSensitive: false,
    },
    {
      label: 'Donazioni ODV (detrazione 35%, limite 30.000 €)',
      spesaAmmessa: donationMethod === 'detrazione' ? eligibleExpense(inputs.donazioniOdv, 30_000) : 0,
      aliquota: 35,
      importo: donationMethod === 'detrazione' ? eligibleExpense(inputs.donazioniOdv, 30_000) * 0.35 : 0,
      subjectToAnnualCap: false,
      incomeSensitive: false,
    },
    {
      label: 'Donazioni a partiti politici (detrazione 26%, limite 30.000 €)',
      spesaAmmessa: eligibleExpense(inputs.donazioniPartiti, 30_000),
      aliquota: 26,
      importo: eligibleExpense(inputs.donazioniPartiti, 30_000) * 0.26,
      subjectToAnnualCap: false,
      incomeSensitive: false,
    },
    {
      label: 'Quote annuali bonus edilizi già maturate',
      spesaAmmessa: nonNegative(inputs.quotaAnnuaBonusEdilizi),
      aliquota: 100,
      importo: nonNegative(inputs.quotaAnnuaBonusEdilizi),
      subjectToAnnualCap: false,
      incomeSensitive: false,
    },
    {
      label: 'Altre detrazioni già calcolate (es. familiari a carico)',
      spesaAmmessa: nonNegative(inputs.altreDetrazioniCalcolate),
      aliquota: 100,
      importo: nonNegative(inputs.altreDetrazioniCalcolate),
      subjectToAnnualCap: false,
      incomeSensitive: false,
    },
  ]

  const children = Math.floor(nonNegative(inputs.numeroFigliACarico))
  let massimaleOneri: number | null = null
  if (redditoComplessivo > 75_000) {
    const baseLimit = redditoComplessivo <= 100_000 ? 14_000 : 8_000
    const coefficient = children === 0 ? 0.5 : children === 1 ? 0.7 : children === 2 ? 0.85 : 1
    massimaleOneri = roundEuro(baseLimit * coefficient)
    let remainingLimit = massimaleOneri
    expenses
      .filter((expense) => expense.subjectToAnnualCap)
      .sort((left, right) => left.aliquota - right.aliquota)
      .forEach((expense) => {
        const admittedExpense = Math.min(expense.spesaAmmessa, remainingLimit)
        remainingLimit -= admittedExpense
        expense.spesaAmmessa = admittedExpense
        expense.importo = admittedExpense * expense.aliquota / 100
      })
  }

  const incomeReduction = redditoComplessivo <= 120_000
    ? 1
    : Math.max(0, Math.min(1, (240_000 - redditoComplessivo) / 120_000))
  expenses.forEach((expense) => {
    if (expense.incomeSensitive) expense.importo *= incomeReduction
    expense.importo = roundEuro(expense.importo)
    expense.spesaAmmessa = roundEuro(expense.spesaAmmessa)
  })

  const totalRequestedCredits = roundEuro(expenses.reduce((sum, expense) => sum + expense.importo, 0))
  const irpefAfterWorkDeduction = Math.max(0, incomeTax.irpefLorda - incomeTax.detrazioneLavoro)
  const detrazioniApplicate = roundEuro(Math.min(totalRequestedCredits, irpefAfterWorkDeduction))
  const detrazioniNonCapienti = roundEuro(totalRequestedCredits - detrazioniApplicate)
  const impostaTotaleStimata = roundEuro(irpefAfterWorkDeduction - detrazioniApplicate
    + incomeTax.addizionaleRegionale + incomeTax.addizionaleComunale)
  const ritenuteEAcconti = roundEuro(employmentTax.ritenuteSubite + nonNegative(inputs.altreRitenuteEAcconti))
  const saldoStimato = roundEuro(impostaTotaleStimata - ritenuteEAcconti)
  const avvisi = [
    'Simulazione parziale: inserisci gli altri redditi imponibili e verifica le spese ammesse, i requisiti soggettivi e i pagamenti tracciabili.',
    'Le spese universitarie vanno inserite già entro i limiti ministeriali; la quota edilizia è la detrazione annua già calcolata in dichiarazioni precedenti.',
  ]
  if (massimaleOneri !== null) {
    avvisi.push(`Applicato il massimale orientativo oneri di ${formatItalianNumber(massimaleOneri)} €; spese sanitarie e interessi sul mutuo prima casa sono escluse dal massimale.`)
  }
  if (redditoComplessivo > 120_000) {
    avvisi.push('Applicata la riduzione per reddito elevato alle detrazioni ordinarie interessate; possono valere eccezioni specifiche.')
  }
  if (detrazioniNonCapienti > 0) {
    avvisi.push('Una parte delle detrazioni supera l’IRPEF disponibile e non è stata sottratta dal saldo.')
  }
  if (donationMethod !== 'nessuno') {
    avvisi.push(`Per le erogazioni ETS/ODV è stata selezionata l’opzione ${donationMethod === 'deduzione' ? 'deduzione' : 'detrazione'} con il maggior risparmio stimato.`)
  }
  if (children === 0 && redditoComplessivo > 75_000) {
    avvisi.push('Per il massimale oneri è stato considerato un coefficiente pari a 0,50 in assenza di figli fiscalmente a carico.')
  }

  return {
    redditoComplessivo,
    deduzioni,
    totaleDeduzioni,
    redditoImponibile,
    irpefLorda: incomeTax.irpefLorda,
    detrazioneLavoro: incomeTax.detrazioneLavoro,
    detrazioniSpese: expenses.map((expense) => ({
      label: expense.label,
      spesaAmmessa: roundEuro(expense.spesaAmmessa),
      aliquota: expense.aliquota,
      importo: roundEuro(expense.importo),
    })),
    totaleDetrazioniRichieste: totalRequestedCredits,
    detrazioniApplicate,
    detrazioniNonCapienti,
    addizionaleRegionale: incomeTax.addizionaleRegionale,
    addizionaleComunale: incomeTax.addizionaleComunale,
    impostaTotaleStimata,
    ritenuteEAcconti,
    saldoStimato,
    tipoSaldo: saldoStimato < 0
      ? 'possibile_rimborso'
      : saldoStimato > 0
        ? 'possibile_versamento'
        : 'in_pareggio',
    massimaleOneri,
    metodoDonazioni: donationMethod,
    avvisi,
  }
}
