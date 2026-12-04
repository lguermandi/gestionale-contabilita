import { describe, expect, it } from 'vitest'
import { buildIncomeStatement, buildPrivateIncomeStatement } from './incomeStatement'

describe('conto economico civilistico gestionale', () => {
  it('costruisce i subtotali scalari e classifica i conti riconoscibili', () => {
    const statement = buildIncomeStatement([
      { conto: 'Ricavi vendite', gestione: 'Tipica', ricavi: 1000, costi: 0, saldo: 1000 },
      { conto: 'Altri proventi', gestione: 'Tipica', ricavi: 100, costi: 0, saldo: 100 },
      { conto: 'Costi materiali', gestione: 'Tipica', ricavi: 0, costi: 200, saldo: -200 },
      { conto: 'Consulenze professionali', gestione: 'Tipica', ricavi: 0, costi: 150, saldo: -150 },
      { conto: 'Interessi passivi', gestione: 'Finanziaria', ricavi: 0, costi: 20, saldo: -20 },
      { conto: 'Imposte sul reddito', gestione: 'Fiscale', ricavi: 0, costi: 30, saldo: -30 },
    ])

    expect(statement).toMatchObject({
      productionValue: 1100,
      productionCosts: 350,
      operatingResult: 750,
      financialResult: -20,
      preTaxResult: 730,
      incomeTaxes: -30,
      netResult: 700,
    })
    expect(statement.sections.find(({ code }) => code === 'A')?.items[0].rows[0]).not.toHaveProperty('gestione')
    expect(statement.sections.find(({ code }) => code === 'A')?.items.map(({ code }) => code)).toEqual(['1', '5'])
    expect(statement.negativeSections.find(({ code }) => code === 'B')?.items.map(({ code }) => code)).toEqual(['6', '7'])
  })

  it('colloca le voci non riconosciute tra le altre e gestisce perdite e sezioni opposte', () => {
    const statement = buildIncomeStatement([
      { conto: 'Entrata non classificata', gestione: 'Tipica', ricavi: 40, costi: 0, saldo: 40 },
      { conto: 'Uscita non classificata', gestione: 'Tipica', ricavi: 0, costi: 75, saldo: -75 },
    ])

    expect(statement.positiveSections[0].items[0]).toMatchObject({ code: '5', rows: [{ conto: 'Entrata non classificata' }] })
    expect(statement.negativeSections[0].items[0]).toMatchObject({ code: '14', rows: [{ conto: 'Uscita non classificata' }] })
    expect(statement.netResult).toBe(-35)
  })

  it('classifica come A1 stipendio e ricavi x lavori e mantiene in A le altre entrate del foglio', () => {
    const accounts = ['stipendio', 'ricavi x lavori', 'donazione', 'entrate diverse', 'paghetta', 'rimborso']
    const statement = buildIncomeStatement(accounts.map((conto) => ({
      conto,
      gestione: 'Tipica',
      ricavi: 10,
      costi: 0,
      saldo: 10,
    })))
    const production = statement.sections.find(({ code }) => code === 'A')

    expect(production?.items.find(({ code }) => code === '1')?.rows.map(({ conto }) => conto).sort()).toEqual([
      'ricavi x lavori',
      'stipendio',
    ].sort())
    expect(production?.items.find(({ code }) => code === '5')?.rows.map(({ conto }) => conto).sort()).toEqual([
      'donazione',
      'entrate diverse',
      'paghetta',
      'rimborso',
    ].sort())
    expect(production?.total).toBe(60)
    expect(statement.sections.find(({ code }) => code === 'B')?.items).toEqual([])
  })

  it('porta gli accrediti sui conti di costo in diminuzione dei costi e le entrate finanziarie in C', () => {
    const statement = buildIncomeStatement([
      { conto: 'caffetteria', gestione: 'Tipica', ricavi: 8.4, costi: 267.01, saldo: -258.61 },
      { conto: 'regali', gestione: 'Tipica', ricavi: 2, costi: 140.48, saldo: -138.48 },
      { conto: 'tempo libero', gestione: 'Tipica', ricavi: 16.39, costi: 1263.52, saldo: -1247.13 },
      { conto: 'uscite diverse', gestione: 'Tipica', ricavi: 20, costi: 931.03, saldo: -911.03 },
      { conto: 'vacanze e viaggi', gestione: 'Tipica', ricavi: 474.71, costi: 390.4, saldo: 84.31 },
      { conto: 'entrate diverse', gestione: 'Finanziaria', ricavi: 30, costi: 0, saldo: 30 },
    ])
    const production = statement.sections.find(({ code }) => code === 'A')
    const costs = statement.sections.find(({ code }) => code === 'B')
    const financial = statement.sections.find(({ code }) => code === 'C')

    expect(production?.items.find(({ code }) => code === '5')?.rows).toMatchObject([
      { conto: 'vacanze e viaggi', importo: 84.31, side: 'positive' },
    ])
    expect(costs?.items.find(({ code }) => code === '14')?.total).toBe(2555.25)
    expect(costs?.total).toBe(2555.25)
    expect(financial?.items.find(({ code }) => code === '16')?.rows).toMatchObject([
      { conto: 'entrate diverse', importo: 30, side: 'positive' },
    ])
    expect(statement.productionValue).toBe(84.31)
    expect(statement.productionCosts).toBe(2555.25)
    expect(statement.operatingResult).toBe(-2470.94)
    expect(statement.financialResult).toBe(30)
  })

  it('separa tutte le componenti finanziarie per gestione anche quando il conto è condiviso', () => {
    const statement = buildIncomeStatement([
      { conto: 'Entrate diverse', gestione: 'Tipica', ricavi: 70, costi: 0, saldo: 70 },
      { conto: 'Entrate diverse', gestione: ' FINANZIARIA ', ricavi: 30, costi: 0, saldo: 30 },
    ])

    expect(statement.sections.find(({ code }) => code === 'A')?.items.flatMap(({ rows }) => rows)).toEqual([
      { conto: 'Entrate diverse', importo: 70, side: 'positive' },
    ])
    expect(statement.sections.find(({ code }) => code === 'C')?.items.find(({ code }) => code === '16')?.rows).toEqual([
      { conto: 'Entrate diverse', importo: 30, side: 'positive' },
    ])
    expect(statement.financialResult).toBe(30)
  })

  it('costruisce un riepilogo personale per entrate, uscite e risultato annuale', () => {
    const statement = buildPrivateIncomeStatement([
      { conto: 'Stipendio', gestione: 'Tipica', ricavi: 1800, costi: 0, saldo: 1800 },
      { conto: 'Interessi attivi', gestione: 'Finanziaria', ricavi: 20, costi: 0, saldo: 20 },
      { conto: 'Affitto casa', gestione: 'Tipica', ricavi: 0, costi: 700, saldo: -700 },
      { conto: 'Spesa supermercato', gestione: 'Tipica', ricavi: 0, costi: 250, saldo: -250 },
    ])

    expect(statement.incomeGroups.map(({ title, total }) => [title, total])).toEqual([
      ['Altre entrate', 1800],
      ['Proventi finanziari', 20],
    ])
    expect(statement.expenseGroups.map(({ title, total }) => [title, total])).toEqual([
      ['Casa e utenze', 700],
      ['Spese quotidiane', 250],
    ])
    expect(statement).toMatchObject({ incomeTotal: 1820, expenseTotal: 950, result: 870 })
  })

  it('consolida accrediti e addebiti dello stesso conto nel costo netto positivo', () => {
    const statement = buildIncomeStatement([
      { conto: 'caffetteria', gestione: 'Tipica', ricavi: 0, costi: 92.75, saldo: -92.75 },
      { conto: 'caffetteria', gestione: 'Tipica', ricavi: 8.4, costi: 0, saldo: 8.4 },
    ])
    const costRows = statement.sections.find(({ code }) => code === 'B')?.items.flatMap(({ rows }) => rows) ?? []

    expect(costRows).toEqual([{ conto: 'caffetteria', importo: 84.35, side: 'negative' }])
    expect(statement.productionCosts).toBe(84.35)
    expect(statement.operatingResult).toBe(-84.35)
  })

  it('mostra i costi in positivo e calcola A meno B', () => {
    const statement = buildIncomeStatement([
      { conto: 'Ricavi vendite', gestione: 'Tipica', ricavi: 2068.55, costi: 0, saldo: 2068.55 },
      { conto: 'Costi servizi', gestione: 'Tipica', ricavi: 0, costi: 2133.69, saldo: -2133.69 },
    ])

    expect(statement.sections.find(({ code }) => code === 'B')?.total).toBe(2133.69)
    expect(statement.productionCosts).toBe(2133.69)
    expect(statement.operatingResult).toBe(-65.14)
  })
})
