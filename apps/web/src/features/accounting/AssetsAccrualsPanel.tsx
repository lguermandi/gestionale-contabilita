import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import {
  deleteAccountingModuleRecord,
  fetchAccountingLockConfig,
  fetchAccountingModuleRecords,
  saveAccountingModuleRecord,
  type AccountingModuleRecord,
} from '../../api/ledgerApi'
import type { LedgerTransaction } from '../../domain/accounting'
import { assertPeriodUnlocked, type PeriodLockConfig } from '../../domain/accountingControls'
import {
  buildDepreciationPosting,
  calculateAccrualAdjustment,
  calculateDepreciationSchedule,
  type AccrualItem,
  type AccrualType,
  type DepreciableAsset,
  type FirstYearDepreciation,
} from '../../domain/fixedAssetsAccruals'
import { queueTransaction } from '../../offline/offlineLedger'
import { useGasSessionStore } from '../../stores/gasSessionStore'
import { formatEuro, formatDateItalian, inputClass, parseItalianAmount, createAccountingId } from './accountingUi'
import { useLedgerStore } from '../../stores/ledgerStore'

interface AssetsAccrualsPanelProps {
  year: number
  token: string | null
  spreadsheetId: string | null
  entity: 'private' | 'business'
  accounts: string[]
  onLedgerChanged: () => void
}

interface AssetForm {
  id: string
  descrizione: string
  dataAcquisto: string
  costoStorico: string
  metodo: 'aliquota' | 'anni'
  aliquotaAnnua: string
  anniAmmortamento: string
  riduzionePrimoAnno: FirstYearDepreciation
  contoCespite: string
  contoFondoAmmortamento: string
  contoCostoAmmortamento: string
  stato: 'attivo' | 'dismesso'
  dataDismissione: string
}

interface AccrualForm {
  id: string
  descrizione: string
  tipo: AccrualType
  importo: string
  contoEconomico: string
  contoPatrimoniale: string
  dataInizioCompetenza: string
  dataFineCompetenza: string
}

const accrualTypes: Array<{ value: AccrualType; label: string }> = [
  { value: 'risconto_attivo', label: 'Risconto attivo' },
  { value: 'risconto_passivo', label: 'Risconto passivo' },
  { value: 'rateo_attivo', label: 'Rateo attivo' },
  { value: 'rateo_passivo', label: 'Rateo passivo' },
]

export function AssetsAccrualsPanel({
  year,
  token,
  spreadsheetId,
  entity,
  accounts,
  onLedgerChanged,
}: AssetsAccrualsPanelProps) {
  const clearToken = useGasSessionStore((state) => state.clearToken)
  const onlineTransactions = useLedgerStore((state) => state.transactions)
  const [assets, setAssets] = useState<DepreciableAsset[]>([])
  const [accruals, setAccruals] = useState<AccrualItem[]>([])
  const [lockConfig, setLockConfig] = useState<PeriodLockConfig | null>(null)
  const [loadedScope, setLoadedScope] = useState('')
  const [activeSection, setActiveSection] = useState<'cespiti' | 'competenza'>('cespiti')
  const [assetForm, setAssetForm] = useState<AssetForm>(() => newAssetForm(year, accounts))
  const [accrualForm, setAccrualForm] = useState<AccrualForm>(() => newAccrualForm(year, accounts))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const scope = `${token || ''}:${spreadsheetId || ''}`
  const loading = Boolean(token && spreadsheetId && loadedScope !== scope)

  useEffect(() => {
    if (!token || !spreadsheetId) return
    let active = true
    void Promise.all([
      fetchAccountingModuleRecords<DepreciableAsset & AccountingModuleRecord>(token, 'Cespiti_Ammortamenti', spreadsheetId),
      fetchAccountingModuleRecords<AccrualItem & AccountingModuleRecord>(token, 'Ratei_Risconti', spreadsheetId),
      fetchAccountingLockConfig(token, spreadsheetId),
    ])
      .then(([loadedAssets, loadedAccruals, loadedLock]) => {
        if (!active) return
        setAssets(loadedAssets)
        setAccruals(loadedAccruals)
        setLockConfig(loadedLock)
      })
      .catch((loadError: unknown) => {
        if (!active) return
        setLockConfig(null)
        const text = loadError instanceof Error ? loadError.message : 'Impossibile caricare cespiti e assestamenti.'
        setError(text)
        if (text.includes('SESSION_EXPIRED')) clearToken()
      })
      .finally(() => { if (active) setLoadedScope(scope) })
    return () => { active = false }
  }, [clearToken, scope, spreadsheetId, token])

  const assetSchedules = useMemo(() => assets.map((asset) => {
    try {
      return { asset, schedule: calculateDepreciationSchedule(asset, year), error: '' }
    } catch (scheduleError) {
      return {
        asset,
        schedule: [],
        error: scheduleError instanceof Error ? scheduleError.message : 'Piano di ammortamento non valido.',
      }
    }
  }), [assets, year])
  const accrualSchedules = useMemo(() => accruals.map((item) => {
    try {
      return { item, adjustment: calculateAccrualAdjustment(item, year), error: '' }
    } catch (adjustmentError) {
      return {
        item,
        adjustment: null,
        error: adjustmentError instanceof Error ? adjustmentError.message : 'Assestamento non valido.',
      }
    }
  }), [accruals, year])

  async function saveAsset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token || !spreadsheetId) return
    const cost = parseItalianAmount(assetForm.costoStorico)
    const rate = assetForm.metodo === 'aliquota' ? parseItalianAmount(assetForm.aliquotaAnnua) : null
    const years = assetForm.metodo === 'anni' ? Number(assetForm.anniAmmortamento) : undefined
    if (cost === null || cost < 0 || (assetForm.metodo === 'aliquota' && (rate === null || rate <= 0 || rate > 100))) {
      setError('Inserisci un costo non negativo e un’aliquota tra 0 e 100, oppure una durata valida.')
      return
    }
    const asset: DepreciableAsset = {
      id: assetForm.id || createAccountingId(),
      descrizione: assetForm.descrizione.trim(),
      dataAcquisto: assetForm.dataAcquisto,
      costoStorico: Math.round(cost * 100) / 100,
      ...(assetForm.metodo === 'aliquota' ? { aliquotaAnnua: rate ?? undefined } : { anniAmmortamento: years }),
      riduzionePrimoAnno: assetForm.riduzionePrimoAnno,
      contoCespite: assetForm.contoCespite,
      contoFondoAmmortamento: assetForm.contoFondoAmmortamento,
      contoCostoAmmortamento: assetForm.contoCostoAmmortamento,
      stato: assetForm.stato,
      ...(assetForm.dataDismissione ? { dataDismissione: assetForm.dataDismissione } : {}),
    }
    try {
      calculateDepreciationSchedule(asset, year)
      setSaving(true)
      setError('')
      const saved = await saveAccountingModuleRecord(token, 'Cespiti_Ammortamenti', asset, spreadsheetId)
      setAssets((current) => [...current.filter((item) => item.id !== saved.id), saved])
      setAssetForm(newAssetForm(year, accounts))
      setMessage('Cespite salvato.')
    } catch (saveError) {
      const text = saveError instanceof Error ? saveError.message : 'Salvataggio cespite non riuscito.'
      if (text.includes('SESSION_EXPIRED')) clearToken()
      setError(text)
    } finally {
      setSaving(false)
    }
  }

  async function saveAccrual(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token || !spreadsheetId) return
    const amount = parseItalianAmount(accrualForm.importo)
    if (amount === null || amount < 0) {
      setError('L’importo deve essere un numero non negativo.')
      return
    }
    const item: AccrualItem = {
      ...accrualForm,
      id: accrualForm.id || createAccountingId(),
      descrizione: accrualForm.descrizione.trim(),
      importo: Math.round(amount * 100) / 100,
    }
    try {
      calculateAccrualAdjustment(item, year)
      setSaving(true)
      setError('')
      const saved = await saveAccountingModuleRecord(token, 'Ratei_Risconti', item, spreadsheetId)
      setAccruals((current) => [...current.filter((entry) => entry.id !== saved.id), saved])
      setAccrualForm(newAccrualForm(year, accounts))
      setMessage('Competenza economica salvata.')
    } catch (saveError) {
      const text = saveError instanceof Error ? saveError.message : 'Salvataggio competenza non riuscito.'
      if (text.includes('SESSION_EXPIRED')) clearToken()
      setError(text)
    } finally {
      setSaving(false)
    }
  }

  async function removeRecord(module: 'Cespiti_Ammortamenti' | 'Ratei_Risconti', id: string) {
    if (!token || !spreadsheetId || !window.confirm('Eliminare questo record contabile?')) return
    setError('')
    setMessage('')
    try {
      await deleteAccountingModuleRecord(token, module, id, spreadsheetId)
      if (module === 'Cespiti_Ammortamenti') setAssets((current) => current.filter((item) => item.id !== id))
      else setAccruals((current) => current.filter((item) => item.id !== id))
      setMessage('Record eliminato e registrato nell’Audit Log.')
    } catch (removeError) {
      const text = removeError instanceof Error ? removeError.message : 'Eliminazione non riuscita.'
      if (text.includes('SESSION_EXPIRED')) clearToken()
      setError(text)
    }
  }

  async function postDepreciation(asset: DepreciableAsset) {
    const quota = calculateDepreciationSchedule(asset, year).find((row) => row.esercizio === year)?.quota || 0
    if (!quota) {
      setError(`Non è prevista una quota per l’esercizio ${year}.`)
      return
    }
    const description = `Ammortamento ${asset.descrizione} esercizio ${year}`
    if (onlineTransactions.some((transaction) => transaction.movimenti.some((movement) => movement.descrizione === description))) {
      setError('La quota di questo cespite risulta già presente in Prima Nota per l’esercizio selezionato.')
      return
    }
    const movements = buildDepreciationPosting(asset, year, quota)
    await queuePosting(`${description}`, `${year}-12-31`, movements)
  }

  async function postAccrual(item: AccrualItem, reversal: boolean) {
    const result = calculateAccrualAdjustment(item, year)
    const movements = reversal ? result.storno : result.scrittura
    const date = reversal ? result.dataStorno : result.dataAssestamento
    if (!movements.length) {
      setError('Non è necessario generare una scrittura per questa competenza nell’esercizio selezionato.')
      return
    }
    await queuePosting(`${reversal ? 'Storno' : 'Assestamento'} ${item.tipo.replace('_', ' ')} ${item.descrizione}`, date, movements)
  }

  async function queuePosting(description: string, date: string, movements: LedgerTransaction['movimenti']) {
    if (!token || !spreadsheetId) {
      setError('Accedi a GAS e seleziona un’entità per verificare il Lock Date e accodare le scritture.')
      return
    }
    setError('')
    setMessage('')
    try {
      const config = lockConfig ?? await fetchAccountingLockConfig(token, spreadsheetId)
      assertPeriodUnlocked(date, config)
      const sourceDescription = movements[0]?.descrizione
      if (sourceDescription && onlineTransactions.some((transaction) => (
        transaction.data === date
        && transaction.movimenti.some((movement) => movement.descrizione === sourceDescription)
      ))) {
        setError('Questa scrittura risulta già presente in Prima Nota.')
        return
      }
      const transaction: LedgerTransaction = {
        id: createAccountingId(),
        data: date,
        totale: movements.reduce((total, movement) => total + movement.dare, 0),
        movimenti: movements,
      }
      await queueTransaction(transaction, entity, spreadsheetId)
      window.dispatchEvent(new Event('accounting:sync-request'))
      onLedgerChanged()
      setMessage(`${description}: scrittura accodata in Prima Nota.`)
    } catch (postingError) {
      const text = postingError instanceof Error ? postingError.message : 'Generazione scrittura non riuscita.'
      if (text.includes('SESSION_EXPIRED')) clearToken()
      setError(text)
    }
  }

  function editAsset(asset: DepreciableAsset) {
    setAssetForm({
      id: asset.id,
      descrizione: asset.descrizione,
      dataAcquisto: asset.dataAcquisto,
      costoStorico: String(asset.costoStorico).replace('.', ','),
      metodo: asset.aliquotaAnnua !== undefined ? 'aliquota' : 'anni',
      aliquotaAnnua: asset.aliquotaAnnua === undefined ? '' : String(asset.aliquotaAnnua).replace('.', ','),
      anniAmmortamento: asset.anniAmmortamento === undefined ? '' : String(asset.anniAmmortamento),
      riduzionePrimoAnno: asset.riduzionePrimoAnno || '50_percento',
      contoCespite: asset.contoCespite,
      contoFondoAmmortamento: asset.contoFondoAmmortamento,
      contoCostoAmmortamento: asset.contoCostoAmmortamento,
      stato: asset.stato,
      dataDismissione: asset.dataDismissione || '',
    })
    setActiveSection('cespiti')
  }

  function editAccrual(item: AccrualItem) {
    setAccrualForm({
      ...item,
      importo: String(item.importo).replace('.', ','),
    })
    setActiveSection('competenza')
  }

  return (
    <div className="space-y-6">
      <div className="flex border-b border-stone-300" role="tablist" aria-label="Cespiti e competenza">
        <button type="button" role="tab" aria-selected={activeSection === 'cespiti'} className={`min-h-10 border-b-2 px-4 text-sm ${activeSection === 'cespiti' ? 'border-emerald-800 font-semibold text-emerald-900' : 'border-transparent text-stone-600'}`} onClick={() => setActiveSection('cespiti')}>Cespiti e ammortamenti</button>
        <button type="button" role="tab" aria-selected={activeSection === 'competenza'} className={`min-h-10 border-b-2 px-4 text-sm ${activeSection === 'competenza' ? 'border-emerald-800 font-semibold text-emerald-900' : 'border-transparent text-stone-600'}`} onClick={() => setActiveSection('competenza')}>Ratei e risconti</button>
      </div>
      {error && <p className="border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">{error}</p>}
      {message && <p className="text-sm text-emerald-800" role="status">{message}</p>}
      {loading && <p className="text-sm text-stone-500">Caricamento cespiti, competenze e Lock Date…</p>}
      {activeSection === 'cespiti'
        ? <section className="space-y-5">
          <AssetEditor
            form={assetForm}
            accounts={accounts}
            saving={saving || loading || !token || !spreadsheetId}
            onChange={setAssetForm}
            onSubmit={(event) => void saveAsset(event)}
            onCancel={() => setAssetForm(newAssetForm(year, accounts))}
          />
          <AssetSchedule
            schedules={assetSchedules}
            year={year}
            onEdit={editAsset}
            onDelete={(id) => void removeRecord('Cespiti_Ammortamenti', id)}
            onPost={(asset) => void postDepreciation(asset).catch((postingError: unknown) => setError(postingError instanceof Error ? postingError.message : 'Generazione quota non riuscita.'))}
          />
        </section>
        : <section className="space-y-5">
          <AccrualEditor
            form={accrualForm}
            accounts={accounts}
            saving={saving || loading || !token || !spreadsheetId}
            onChange={setAccrualForm}
            onSubmit={(event) => void saveAccrual(event)}
            onCancel={() => setAccrualForm(newAccrualForm(year, accounts))}
          />
          <AccrualSchedule
            schedules={accrualSchedules}
            year={year}
            onEdit={editAccrual}
            onDelete={(id) => void removeRecord('Ratei_Risconti', id)}
            onPost={(item, reversal) => void postAccrual(item, reversal).catch((postingError: unknown) => setError(postingError instanceof Error ? postingError.message : 'Generazione assestamento non riuscita.'))}
          />
        </section>}
    </div>
  )
}

function AssetEditor({
  form, accounts, saving, onChange, onSubmit, onCancel,
}: {
  form: AssetForm
  accounts: string[]
  saving: boolean
  onChange: (form: AssetForm) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  onCancel: () => void
}) {
  const update = (patch: Partial<AssetForm>) => onChange({ ...form, ...patch })
  return (
    <form onSubmit={onSubmit} className="grid gap-3 border border-stone-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-3">
      <div className="sm:col-span-2 lg:col-span-3"><h2 className="text-lg font-semibold">{form.id ? 'Modifica cespite' : 'Nuovo cespite ammortizzabile'}</h2><p className="mt-1 text-xs text-stone-500">Il piano pro-rata usa i giorni effettivi dell’esercizio; la riduzione del primo anno è configurabile.</p></div>
      <Field label="Descrizione"><input className={inputClass} value={form.descrizione} onChange={(event) => update({ descrizione: event.target.value })} maxLength={200} required /></Field>
      <Field label="Data acquisto"><input className={inputClass} type="date" value={form.dataAcquisto} onChange={(event) => update({ dataAcquisto: event.target.value })} required /></Field>
      <Field label="Costo storico (€)"><input className={inputClass} inputMode="decimal" value={form.costoStorico} onChange={(event) => update({ costoStorico: event.target.value })} required /></Field>
      <Field label="Metodo ammortamento"><select className={inputClass} value={form.metodo} onChange={(event) => update({ metodo: event.target.value as AssetForm['metodo'] })}><option value="aliquota">Aliquota annua</option><option value="anni">Anni</option></select></Field>
      {form.metodo === 'aliquota'
        ? <Field label="Aliquota annua (%)"><input className={inputClass} inputMode="decimal" value={form.aliquotaAnnua} onChange={(event) => update({ aliquotaAnnua: event.target.value })} required /></Field>
        : <Field label="Durata (anni)"><input className={inputClass} type="number" min="1" step="1" value={form.anniAmmortamento} onChange={(event) => update({ anniAmmortamento: event.target.value })} required /></Field>}
      <Field label="Primo anno"><select className={inputClass} value={form.riduzionePrimoAnno} onChange={(event) => update({ riduzionePrimoAnno: event.target.value as FirstYearDepreciation })}><option value="50_percento">Riduzione al 50%</option><option value="pro_rata">Pro-rata temporis</option><option value="intera">Quota intera</option></select></Field>
      <Field label="Conto cespite"><AccountSelect accounts={accounts} value={form.contoCespite} onChange={(value) => update({ contoCespite: value })} /></Field>
      <Field label="Fondo ammortamento"><AccountSelect accounts={accounts} value={form.contoFondoAmmortamento} onChange={(value) => update({ contoFondoAmmortamento: value })} /></Field>
      <Field label="Costo ammortamento"><AccountSelect accounts={accounts} value={form.contoCostoAmmortamento} onChange={(value) => update({ contoCostoAmmortamento: value })} /></Field>
      <Field label="Stato"><select className={inputClass} value={form.stato} onChange={(event) => update({ stato: event.target.value as AssetForm['stato'] })}><option value="attivo">Attivo</option><option value="dismesso">Dismesso</option></select></Field>
      {form.stato === 'dismesso' && <Field label="Data dismissione"><input className={inputClass} type="date" value={form.dataDismissione} onChange={(event) => update({ dataDismissione: event.target.value })} required /></Field>}
      <div className="flex items-end gap-2"><button type="submit" className="min-h-10 bg-emerald-800 px-4 text-sm font-medium text-white disabled:opacity-50" disabled={saving}>{saving ? 'Salvataggio…' : 'Salva cespite'}</button>{form.id && <button type="button" className="min-h-10 border border-stone-300 px-4 text-sm" onClick={onCancel}>Annulla modifica</button>}</div>
    </form>
  )
}

function AssetSchedule({
  schedules, year, onEdit, onDelete, onPost,
}: {
  schedules: Array<{ asset: DepreciableAsset; schedule: ReturnType<typeof calculateDepreciationSchedule>; error: string }>
  year: number
  onEdit: (asset: DepreciableAsset) => void
  onDelete: (id: string) => void
  onPost: (asset: DepreciableAsset) => void
}) {
  return (
    <div className="space-y-3">
      <h2 className="text-lg font-semibold">Piano annuale e quota {year}</h2>
      {!schedules.length && <p className="border border-stone-200 bg-white px-4 py-6 text-center text-sm text-stone-500">Nessun cespite registrato.</p>}
      {schedules.map(({ asset, schedule, error }) => {
        const current = schedule.find((item) => item.esercizio === year)
        return (
          <article key={asset.id} className="border border-stone-200 bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h3 className="font-semibold">{asset.descrizione}</h3><p className="mt-1 text-xs text-stone-500">Acquisto {formatDateItalian(asset.dataAcquisto)} · {asset.stato === 'attivo' ? 'Attivo' : `Dismesso il ${formatDateItalian(asset.dataDismissione || '')}`}</p></div>
              <div className="flex gap-3 text-xs"><button className="text-emerald-900 underline" type="button" onClick={() => onEdit(asset)}>Modifica</button><button className="text-rose-700 underline" type="button" onClick={() => onDelete(asset.id)}>Elimina</button></div>
            </div>
            {error ? <p className="mt-3 text-sm text-rose-700">{error}</p> : (
              <>
                <div className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
                  <p>Costo storico <strong>{formatEuro.format(asset.costoStorico)}</strong></p>
                  <p>Quota {year} <strong>{formatEuro.format(current?.quota || 0)}</strong></p>
                  <p>Valore netto a fine esercizio <strong>{formatEuro.format(current?.valoreNetto ?? asset.costoStorico)}</strong></p>
                </div>
                {schedule.length > 0 && <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[500px] text-sm"><thead className="bg-stone-100 text-xs text-stone-600"><tr><th className="px-3 py-2 text-left">Esercizio</th><th className="px-3 py-2 text-right">Quota</th><th className="px-3 py-2 text-right">Fondo ammortamento</th><th className="px-3 py-2 text-right">Netto</th></tr></thead><tbody className="divide-y divide-stone-100">{schedule.map((row) => <tr key={row.esercizio}><td className="px-3 py-2">{row.esercizio}</td><td className="px-3 py-2 text-right">{formatEuro.format(row.quota)}</td><td className="px-3 py-2 text-right">{formatEuro.format(row.fondoAmmortamento)}</td><td className="px-3 py-2 text-right">{formatEuro.format(row.valoreNetto)}</td></tr>)}</tbody></table></div>}
                <button type="button" className="mt-3 min-h-9 border border-emerald-800 px-3 text-xs font-medium text-emerald-900 disabled:opacity-40" onClick={() => onPost(asset)} disabled={!current?.quota}>Genera quota in Prima Nota</button>
              </>
            )}
          </article>
        )
      })}
    </div>
  )
}

function AccrualEditor({
  form, accounts, saving, onChange, onSubmit, onCancel,
}: {
  form: AccrualForm
  accounts: string[]
  saving: boolean
  onChange: (form: AccrualForm) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  onCancel: () => void
}) {
  const update = (patch: Partial<AccrualForm>) => onChange({ ...form, ...patch })
  return (
    <form onSubmit={onSubmit} className="grid gap-3 border border-stone-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-3">
      <div className="sm:col-span-2 lg:col-span-3"><h2 className="text-lg font-semibold">{form.id ? 'Modifica competenza' : 'Nuovo rateo o risconto'}</h2><p className="mt-1 text-xs text-stone-500">La quota è ripartita pro-rata temporis sui giorni effettivi del periodo.</p></div>
      <Field label="Descrizione"><input className={inputClass} value={form.descrizione} onChange={(event) => update({ descrizione: event.target.value })} maxLength={200} required /></Field>
      <Field label="Tipologia"><select className={inputClass} value={form.tipo} onChange={(event) => update({ tipo: event.target.value as AccrualType })}>{accrualTypes.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></Field>
      <Field label="Importo complessivo (€)"><input className={inputClass} inputMode="decimal" value={form.importo} onChange={(event) => update({ importo: event.target.value })} required /></Field>
      <Field label="Conto economico"><AccountSelect accounts={accounts} value={form.contoEconomico} onChange={(value) => update({ contoEconomico: value })} /></Field>
      <Field label="Conto patrimoniale"><AccountSelect accounts={accounts} value={form.contoPatrimoniale} onChange={(value) => update({ contoPatrimoniale: value })} /></Field>
      <Field label="Inizio competenza"><input className={inputClass} type="date" value={form.dataInizioCompetenza} onChange={(event) => update({ dataInizioCompetenza: event.target.value })} required /></Field>
      <Field label="Fine competenza"><input className={inputClass} type="date" value={form.dataFineCompetenza} onChange={(event) => update({ dataFineCompetenza: event.target.value })} required /></Field>
      <div className="flex items-end gap-2"><button type="submit" className="min-h-10 bg-emerald-800 px-4 text-sm font-medium text-white disabled:opacity-50" disabled={saving}>{saving ? 'Salvataggio…' : 'Salva competenza'}</button>{form.id && <button type="button" className="min-h-10 border border-stone-300 px-4 text-sm" onClick={onCancel}>Annulla modifica</button>}</div>
    </form>
  )
}

function AccrualSchedule({
  schedules, year, onEdit, onDelete, onPost,
}: {
  schedules: Array<{ item: AccrualItem; adjustment: ReturnType<typeof calculateAccrualAdjustment> | null; error: string }>
  year: number
  onEdit: (item: AccrualItem) => void
  onDelete: (id: string) => void
  onPost: (item: AccrualItem, reversal: boolean) => void
}) {
  return (
    <div className="space-y-3">
      <h2 className="text-lg font-semibold">Ratei e risconti · esercizio {year}</h2>
      {!schedules.length && <p className="border border-stone-200 bg-white px-4 py-6 text-center text-sm text-stone-500">Nessuna competenza registrata.</p>}
      {schedules.map(({ item, adjustment, error }) => (
        <article key={item.id} className="border border-stone-200 bg-white p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h3 className="font-semibold">{item.descrizione}</h3><p className="mt-1 text-xs text-stone-500">{accrualTypes.find((type) => type.value === item.tipo)?.label} · {formatDateItalian(item.dataInizioCompetenza)} – {formatDateItalian(item.dataFineCompetenza)}</p></div>
            <div className="flex gap-3 text-xs"><button className="text-emerald-900 underline" type="button" onClick={() => onEdit(item)}>Modifica</button><button className="text-rose-700 underline" type="button" onClick={() => onDelete(item.id)}>Elimina</button></div>
          </div>
          {error ? <p className="mt-3 text-sm text-rose-700">{error}</p> : adjustment && <>
            <div className="mt-3 grid gap-2 text-sm sm:grid-cols-3"><p>Importo <strong>{formatEuro.format(item.importo)}</strong></p><p>Quota di competenza {year} <strong>{formatEuro.format(adjustment.quotaEsercizio)}</strong></p><p>Assestamento al 31/12 <strong>{formatEuro.format(adjustment.importoAssestamento)}</strong></p></div>
            <p className="mt-2 text-xs text-stone-500">Periodo: {adjustment.giorniPeriodo} giorni · quota esercizio: {adjustment.giorniEsercizio} giorni</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="min-h-9 border border-emerald-800 px-3 text-xs font-medium text-emerald-900 disabled:opacity-40" onClick={() => onPost(item, false)} disabled={!adjustment.scrittura.length}>Genera assestamento</button>
              <button type="button" className="min-h-9 border border-stone-400 px-3 text-xs font-medium text-stone-700 disabled:opacity-40" onClick={() => onPost(item, true)} disabled={!adjustment.storno.length}>Genera storno {year + 1}</button>
            </div>
          </>}
        </article>
      ))}
    </div>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block text-xs text-stone-600">{label}<div className="mt-1">{children}</div></label>
}

function AccountSelect({ accounts, value, onChange }: { accounts: string[]; value: string; onChange: (value: string) => void }) {
  return <select className={inputClass} value={value} onChange={(event) => onChange(event.target.value)} required>
    {accounts.map((account) => <option key={account}>{account}</option>)}
  </select>
}

function newAssetForm(year: number, accounts: string[]): AssetForm {
  const firstAccount = (pattern: RegExp, fallback: string) => accounts.find((account) => pattern.test(account)) || accounts[0] || fallback
  return {
    id: '',
    descrizione: '',
    dataAcquisto: `${year}-01-01`,
    costoStorico: '',
    metodo: 'anni',
    aliquotaAnnua: '',
    anniAmmortamento: '5',
    riduzionePrimoAnno: '50_percento',
    contoCespite: firstAccount(/impianti|attrezzature|cespiti|beni materiali/i, 'Impianti e macchinari'),
    contoFondoAmmortamento: firstAccount(/fondo ammortamento/i, 'Fondo ammortamento'),
    contoCostoAmmortamento: firstAccount(/ammortamenti/i, 'Ammortamento cespiti'),
    stato: 'attivo',
    dataDismissione: '',
  }
}

function newAccrualForm(year: number, accounts: string[]): AccrualForm {
  const firstAccount = (pattern: RegExp, fallback: string) => accounts.find((account) => pattern.test(account)) || accounts[0] || fallback
  return {
    id: '',
    descrizione: '',
    tipo: 'risconto_attivo',
    importo: '',
    contoEconomico: firstAccount(/costi|ricavi/i, 'Costi per servizi'),
    contoPatrimoniale: firstAccount(/ratei|risconti/i, 'Ratei e risconti attivi'),
    dataInizioCompetenza: `${year}-01-01`,
    dataFineCompetenza: `${year}-12-31`,
  }
}
