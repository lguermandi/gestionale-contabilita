import { useEffect, useState, type FormEvent } from 'react'
import { fetchAccountingLockConfig, saveTransaction } from '../../api/ledgerApi'
import {
  validateTransaction,
  type LedgerMovement,
  type LedgerTransaction,
} from '../../domain/accounting'
import { assertPeriodUnlocked, type PeriodLockConfig } from '../../domain/accountingControls'
import { useGasSessionStore } from '../../stores/gasSessionStore'
import { queueTransaction } from '../../offline/offlineLedger'
import { useOfflineSyncStore } from '../../stores/offlineSyncStore'

interface DraftMovement {
  key: string
  conto: string
  gestione: string
  dare: string
  avere: string
}

function getPeriodLockMessage(date: string, config: PeriodLockConfig): string {
  try {
    assertPeriodUnlocked(date, config)
    return ''
  } catch (error) {
    return error instanceof Error ? error.message : 'Il periodo contabile è bloccato.'
  }
}

const inputClass = 'min-h-10 w-full border border-stone-300 bg-white px-3 text-sm focus:border-emerald-700 focus:outline-none'
function createId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16)
    return (character === 'x' ? random : (random & 0x3) | 0x8).toString(16)
  })
}

const newMovement = (): DraftMovement => ({
  key: createId(),
  conto: '',
  gestione: '',
  dare: '',
  avere: '',
})

const quickCauses = [
  { id: 'invoice-receipt', label: 'Incasso fattura' },
  { id: 'supplier-payment', label: 'Pagamento fornitore' },
  { id: 'bank-transfer', label: 'Giroconto bancario' },
  { id: 'bank-fees', label: 'Commissioni bancarie' },
  { id: 'tax-payment', label: 'Versamento F24' },
] as const

function localDate(year: number) {
  const date = new Date()
  return year === date.getFullYear()
    ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
    : `${year}-01-01`
}

export function TransactionForm({
  year,
  entity,
  spreadsheetId,
  accounts,
  managements,
  onSaved,
}: {
  year: number
  entity: 'private' | 'business'
  spreadsheetId: string
  accounts: string[]
  managements: string[]
  onSaved: () => void
}) {
  const token = useGasSessionStore((state) => state.token)
  const clearToken = useGasSessionStore((state) => state.clearToken)
  const online = useOfflineSyncStore((state) => state.online)
  const [date, setDate] = useState(() => localDate(year))
  const [description, setDescription] = useState('')
  const [movements, setMovements] = useState([newMovement(), newMovement()])
  const [errors, setErrors] = useState<string[]>([])
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [lockData, setLockData] = useState<{
    token: string
    spreadsheetId: string
    config?: PeriodLockConfig
    error?: string
  } | null>(null)
  const [administrativeUnlockReason, setAdministrativeUnlockReason] = useState('')
  const matchingLockData = lockData?.token === token && lockData.spreadsheetId === spreadsheetId
    ? lockData
    : null
  const lockConfig = matchingLockData?.config || null
  const lockConfigError = matchingLockData?.error || ''
  const lockConfigLoading = Boolean(token && spreadsheetId && !matchingLockData)

  useEffect(() => {
    if (!token || !spreadsheetId) return
    let active = true
    void fetchAccountingLockConfig(token, spreadsheetId)
      .then((config) => { if (active) setLockData({ token, spreadsheetId, config }) })
      .catch((error: unknown) => {
        if (!active) return
        const message = error instanceof Error ? error.message : 'Impossibile verificare il Lock Date.'
        setLockData({ token, spreadsheetId, error: message })
        if (message.includes('SESSION_EXPIRED')) clearToken()
      })
    return () => { active = false }
  }, [clearToken, spreadsheetId, token])

  const blockedReason = lockConfig ? getPeriodLockMessage(date, lockConfig) : ''

  const totalDebit = movements.reduce((sum, movement) => sum + (Number(movement.dare) || 0), 0)
  const totalCredit = movements.reduce((sum, movement) => sum + (Number(movement.avere) || 0), 0)

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage('')
    const ledgerMovements: LedgerMovement[] = movements.map((movement) => ({
      conto: movement.conto,
      descrizione: description,
      gestione: movement.gestione,
      dare: Number(movement.dare) || 0,
      avere: Number(movement.avere) || 0,
    }))
    const transaction = { data: date, movimenti: ledgerMovements }
    const validationErrors = validateTransaction(transaction)
    if (date.slice(0, 4) !== String(year)) validationErrors.push(`La data deve appartenere all’esercizio ${year}.`)
    if (token && online && lockConfigLoading) validationErrors.push('Attendi il controllo del Lock Date.')
    if (token && online && lockConfigError) validationErrors.push(`Impossibile verificare il Lock Date: ${lockConfigError}`)
    if (blockedReason && !administrativeUnlockReason.trim()) validationErrors.push(blockedReason)
    if (blockedReason && administrativeUnlockReason.trim() && (!token || !online)) {
      validationErrors.push('Lo sblocco amministrativo richiede connessione e sessione GAS attive.')
    }
    setErrors(validationErrors)
    if (validationErrors.length) return
    setSaving(true)
    try {
      const record: LedgerTransaction = {
        ...transaction,
        id: createId(),
        totale: totalDebit,
      }
      if (blockedReason && administrativeUnlockReason.trim()) {
        if (!token || !online) throw new Error('Lo sblocco amministrativo richiede connessione e sessione GAS attive.')
        await saveTransaction(token, record, entity, spreadsheetId, {
          motivazione: administrativeUnlockReason.trim(),
        })
        setMessage('Registrazione autorizzata dall’amministratore e salvata in Prima Nota.')
      } else {
        await queueTransaction(record, entity, spreadsheetId)
        setMessage(token && online
          ? 'Registrazione salvata in locale; sincronizzazione avviata.'
          : 'Registrazione salvata sul dispositivo, in attesa di rete e accesso GAS.')
        window.dispatchEvent(new Event('accounting:sync-request'))
      }
      setDescription('')
      setMovements([newMovement(), newMovement()])
      setErrors([])
      setAdministrativeUnlockReason('')
      onSaved()
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Salvataggio non riuscito.'
      if (text.includes('SESSION_EXPIRED')) clearToken()
      setMessage(text)
    } finally {
      setSaving(false)
    }
  }

  function updateMovement(key: string, field: keyof Omit<DraftMovement, 'key'>, value: string) {
    setMovements((current) => current.map((movement) =>
      movement.key === key ? { ...movement, [field]: value } : movement,
    ))
  }

  function applyQuickCause(cause: typeof quickCauses[number]['id']) {
    const findAccount = (pattern: RegExp, fallback: string) => (
      accounts.find((account) => pattern.test(account.toLocaleLowerCase('it'))) || fallback
    )
    const bankAccounts = accounts.filter((account) => /banca|cassa|conto corrente|liquidit|postepay|paypal/i.test(account))
    const bankDebit = bankAccounts[0] || findAccount(/banca|cassa|liquidit/i, 'Banca c/c')
    const bankCredit = bankAccounts[1] || bankDebit
    const rows = [newMovement(), newMovement()]
    let quickDescription: string

    if (cause === 'invoice-receipt') {
      quickDescription = 'Incasso fattura'
      rows[0] = { ...rows[0], conto: bankDebit }
      rows[1] = { ...rows[1], conto: findAccount(/crediti.*clienti|clienti/i, 'Crediti v/clienti') }
    } else if (cause === 'supplier-payment') {
      quickDescription = 'Pagamento fornitore'
      rows[0] = { ...rows[0], conto: findAccount(/debiti.*fornitori|fornitori/i, 'Debiti v/fornitori') }
      rows[1] = { ...rows[1], conto: bankDebit }
    } else if (cause === 'bank-transfer') {
      quickDescription = 'Giroconto bancario'
      rows[0] = { ...rows[0], conto: bankCredit }
      rows[1] = { ...rows[1], conto: bankDebit }
    } else if (cause === 'bank-fees') {
      quickDescription = 'Commissioni bancarie'
      rows[0] = { ...rows[0], conto: findAccount(/commissioni.*banc|spese banc|oneri banc/i, 'Commissioni bancarie'), gestione: managements[0] || '' }
      rows[1] = { ...rows[1], conto: bankDebit }
    } else {
      quickDescription = 'Versamento F24'
      rows[0] = { ...rows[0], conto: findAccount(/debiti.*tribut|erario c|tributi/i, 'Debiti tributari') }
      rows[1] = { ...rows[1], conto: bankDebit }
    }

    setDescription(quickDescription)
    setMovements(rows)
    setErrors([])
    setMessage('')
  }

  return (
    <section className="mx-auto w-full max-w-6xl px-5 py-8 md:px-8">
      <div className="mb-6 border-b border-stone-200 pb-5">
        <p className="mb-2 text-xs font-semibold uppercase text-emerald-800">Registrazioni</p>
        <h1 className="text-2xl font-semibold text-stone-900">Partita doppia</h1>
        <p className="mt-2 text-sm text-stone-600">Ogni registrazione deve quadrare prima di essere inviata al foglio annuale.</p>
      </div>
      {lockConfigLoading && <p className="text-sm text-stone-500">Verifica Lock Date in corso…</p>}
      {blockedReason && <div className="space-y-2 border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950" role="status">
        <p>{blockedReason} Per proseguire è necessaria l’autorizzazione dell’amministratore contabile.</p>
        <label className="block text-xs text-stone-700">Motivazione dello sblocco
          <input className={`${inputClass} mt-1`} value={administrativeUnlockReason} onChange={(event) => setAdministrativeUnlockReason(event.target.value)} maxLength={300} placeholder="Indica il motivo della rettifica" />
        </label>
      </div>}
      {lockConfigError && <p className="border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status">Lock Date non caricato: {lockConfigError}. Il server applicherà comunque il controllo prima di salvare.</p>}

      {!token && <p className="mb-5 border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Puoi registrare offline: i movimenti resteranno in coda fino all’accesso a GAS e al ripristino della rete.</p>}

      <form onSubmit={handleSave} className="space-y-5">
        <section className="border border-stone-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-stone-800">Causali rapide</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {quickCauses.map((cause) => <button key={cause.id} type="button" className="min-h-9 border border-emerald-800 px-3 text-xs font-medium text-emerald-900 hover:bg-emerald-50" onClick={() => applyQuickCause(cause.id)}>{cause.label}</button>)}
          </div>
          <p className="mt-2 text-xs text-stone-500">Le causali impostano descrizione e conti proposti; verifica i conti e inserisci gli importi prima di registrare.</p>
        </section>

        <div className="grid gap-4 border border-stone-200 bg-white p-5 sm:grid-cols-[200px_1fr]">
          <label className="block text-sm text-stone-700">
            Data
            <input className={`${inputClass} mt-1`} type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
          </label>
          <label className="block text-sm text-stone-700">
            Descrizione
            <input className={`${inputClass} mt-1`} value={description} onChange={(event) => setDescription(event.target.value)} maxLength={200} required />
          </label>
        </div>

        <div className="hidden overflow-x-auto border border-stone-200 bg-white md:block">
          <table className="w-full min-w-[860px] border-collapse text-left text-sm">
            <thead className="bg-stone-100 text-xs uppercase text-stone-600">
              <tr>
                <th className="px-3 py-3 font-semibold">Conto</th>
                <th className="px-3 py-3 font-semibold">Gestione</th>
                <th className="px-3 py-3 text-right font-semibold">Dare</th>
                <th className="px-3 py-3 text-right font-semibold">Avere</th>
                <th className="w-12 px-3 py-3"><span className="sr-only">Azioni</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {movements.map((movement) => (
                <tr key={movement.key}>
                  <td className="p-2">
                    <input className={inputClass} list="ledger-accounts" aria-label="Conto" value={movement.conto} onChange={(event) => updateMovement(movement.key, 'conto', event.target.value)} />
                  </td>
                  <td className="p-2">
                    <input className={inputClass} list="ledger-managements" aria-label="Gestione" value={movement.gestione} onChange={(event) => updateMovement(movement.key, 'gestione', event.target.value)} />
                  </td>
                  <td className="p-2">
                    <input className={`${inputClass} text-right tabular-nums`} aria-label="Dare" type="number" min="0" step="0.01" value={movement.dare} onChange={(event) => updateMovement(movement.key, 'dare', event.target.value)} />
                  </td>
                  <td className="p-2">
                    <input className={`${inputClass} text-right tabular-nums`} aria-label="Avere" type="number" min="0" step="0.01" value={movement.avere} onChange={(event) => updateMovement(movement.key, 'avere', event.target.value)} />
                  </td>
                  <td className="p-2 text-center">
                    <button className="size-10 text-lg text-stone-500 hover:bg-stone-100 disabled:opacity-30" type="button" aria-label="Rimuovi riga" title="Rimuovi riga" disabled={movements.length <= 2} onClick={() => setMovements((current) => current.filter((item) => item.key !== movement.key))}>×</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 px-4 py-3">
            <button className="text-sm font-medium text-emerald-900 underline" type="button" onClick={() => setMovements((current) => [...current, newMovement()])}>Aggiungi riga</button>
            <div className="flex gap-6 text-sm tabular-nums">
              <span>Dare <strong>{totalDebit.toFixed(2)} €</strong></span>
              <span>Avere <strong>{totalCredit.toFixed(2)} €</strong></span>
              <span className={Math.round(totalDebit * 100) === Math.round(totalCredit * 100) && totalDebit > 0 ? 'font-semibold text-emerald-800' : 'font-semibold text-rose-700'}>
                {Math.round(totalDebit * 100) === Math.round(totalCredit * 100) && totalDebit > 0 ? 'Quadrata' : 'Da quadrare'}
              </span>
            </div>
          </div>
        </div>

        <div className="grid gap-3 md:hidden">
          {movements.map((movement, index) => (
            <section key={movement.key} className="grid gap-3 border border-stone-200 bg-white p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-stone-800">Riga {index + 1}</h2>
                <button className="size-10 text-lg text-stone-500 hover:bg-stone-100 disabled:opacity-30" type="button" aria-label={`Rimuovi riga ${index + 1}`} title="Rimuovi riga" disabled={movements.length <= 2} onClick={() => setMovements((current) => current.filter((item) => item.key !== movement.key))}>×</button>
              </div>
              <label className="block text-xs font-medium text-stone-600">
                Conto
                <input className={`${inputClass} mt-1`} list="ledger-accounts" value={movement.conto} onChange={(event) => updateMovement(movement.key, 'conto', event.target.value)} />
              </label>
              <label className="block text-xs font-medium text-stone-600">
                Gestione
                <input className={`${inputClass} mt-1`} list="ledger-managements" value={movement.gestione} onChange={(event) => updateMovement(movement.key, 'gestione', event.target.value)} />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-medium text-stone-600">
                  Dare
                  <input className={`${inputClass} mt-1 text-right tabular-nums`} type="number" min="0" step="0.01" value={movement.dare} onChange={(event) => updateMovement(movement.key, 'dare', event.target.value)} />
                </label>
                <label className="block text-xs font-medium text-stone-600">
                  Avere
                  <input className={`${inputClass} mt-1 text-right tabular-nums`} type="number" min="0" step="0.01" value={movement.avere} onChange={(event) => updateMovement(movement.key, 'avere', event.target.value)} />
                </label>
              </div>
            </section>
          ))}
        </div>

        <datalist id="ledger-accounts">{accounts.map((account) => <option key={account} value={account} />)}</datalist>
        <datalist id="ledger-managements">{managements.map((management) => <option key={management} value={management} />)}</datalist>

        {errors.length > 0 && <ul className="list-disc border border-rose-200 bg-rose-50 px-8 py-3 text-sm text-rose-800">{errors.map((error) => <li key={error}>{error}</li>)}</ul>}
        {message && <p className="text-sm text-stone-700" role="status">{message}</p>}
        <div className="flex justify-end">
          <button className="min-h-11 bg-emerald-800 px-5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50" type="submit" disabled={saving}>
            {saving ? 'Salvataggio…' : 'Registra movimento'}
          </button>
        </div>
      </form>
    </section>
  )
}