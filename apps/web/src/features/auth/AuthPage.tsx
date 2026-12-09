import { useState, type FormEvent } from 'react'
import { confirmPasswordReset, loginToGas, requestPasswordReset, type GasLoginResponse } from '../../api/ledgerApi'

type AuthView = 'login' | 'request-reset' | 'confirm-reset'

export function AuthPage({ onAuthenticated }: { onAuthenticated: (session: GasLoginResponse) => void }) {
  const initialToken = new URLSearchParams(window.location.search).get('resetToken') ?? ''
  const [view, setView] = useState<AuthView>(initialToken ? 'confirm-reset' : 'login')
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [resetToken, setResetToken] = useState(initialToken)
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [submitting, setSubmitting] = useState(false)

  function changeView(nextView: AuthView) {
    setView(nextView)
    setError('')
    setNotice('')
  }

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    try {
      onAuthenticated(await loginToGas(identifier, password))
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : 'Accesso non riuscito. Riprova.')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleRequestReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    setNotice('')
    try {
      await requestPasswordReset(identifier)
      setNotice('Se l’account corrisponde ai dati inseriti, riceverai un messaggio con le istruzioni per reimpostare la password.')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Richiesta non riuscita. Riprova più tardi.')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleConfirmReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setNotice('')
    if (newPassword !== confirmPassword) {
      setError('Le password inserite non coincidono.')
      return
    }

    setSubmitting(true)
    try {
      await confirmPasswordReset(resetToken.trim(), newPassword)
      const currentUrl = new URL(window.location.href)
      currentUrl.searchParams.delete('resetToken')
      window.history.replaceState({}, '', currentUrl)
      setResetToken('')
      setPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setView('login')
      setNotice('Password aggiornata. Ora puoi accedere con la nuova password.')
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : 'Reimpostazione non riuscita. Verifica il codice e riprova.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="grid min-h-screen bg-stone-100 lg:grid-cols-[minmax(0,1.1fr)_minmax(25rem,0.9fr)]">
      <section className="relative hidden overflow-hidden bg-emerald-950 px-12 py-14 text-white lg:flex lg:flex-col lg:justify-between xl:px-20">
        <div aria-hidden="true" className="absolute -right-36 -top-32 size-[34rem] rounded-full border border-emerald-800/70" />
        <div aria-hidden="true" className="absolute -right-12 -top-8 size-[25rem] rounded-full border border-emerald-800/70" />
        <div className="relative flex items-center gap-3">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" aria-hidden="true" className="size-11" />
          <span className="text-sm font-semibold tracking-wide">GESTIONALE CONTABILE</span>
        </div>
        <div className="relative max-w-xl">
          <p className="text-sm font-medium uppercase tracking-[0.2em] text-emerald-300">Il tuo spazio di lavoro</p>
          <h1 className="mt-5 text-4xl font-semibold leading-tight xl:text-5xl">Una gestione chiara, sicura e sempre sotto controllo.</h1>
          <p className="mt-6 max-w-lg text-base leading-7 text-emerald-100/80">
            Accedi alla contabilità e agli strumenti aziendali con un account personale e autorizzazioni specifiche per ogni entità.
          </p>
          <div className="mt-10 flex items-center gap-3 text-sm text-emerald-100/80">
            <span className="grid size-8 place-items-center rounded-full border border-emerald-700 text-emerald-300" aria-hidden="true">✓</span>
            Accesso protetto e permessi per ruolo
          </div>
        </div>
        <p className="relative text-xs text-emerald-200/60">Gestionale contabile · Accesso riservato agli utenti autorizzati</p>
      </section>

      <section className="flex min-h-screen items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" aria-hidden="true" className="size-10" />
            <span className="text-sm font-semibold tracking-wide text-emerald-950">GESTIONALE CONTABILE</span>
          </div>
          <div className="border border-stone-200 bg-white p-6 shadow-sm sm:p-9">
            {view === 'login' && (
              <>
                <p className="text-sm font-medium text-emerald-800">Bentornato</p>
                <h2 className="mt-2 text-2xl font-semibold tracking-tight text-stone-950">Accedi al tuo account</h2>
                <p className="mt-2 text-sm leading-6 text-stone-600">Inserisci le credenziali personali per continuare.</p>
                <form className="mt-7 grid gap-5" onSubmit={(event) => void handleLogin(event)}>
                  <label className="grid gap-1.5 text-sm font-medium text-stone-700">
                    Email o username
                    <input
                      autoComplete="username"
                      autoFocus
                      className="min-h-12 border border-stone-300 bg-white px-3 text-base text-stone-950 outline-none transition focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
                      value={identifier}
                      onChange={(event) => setIdentifier(event.target.value)}
                      required
                    />
                  </label>
                  <label className="grid gap-1.5 text-sm font-medium text-stone-700">
                    Password
                    <span className="relative block">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        className="min-h-12 w-full border border-stone-300 bg-white px-3 pr-20 text-base text-stone-950 outline-none transition focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        required
                      />
                      <button
                        type="button"
                        className="absolute inset-y-0 right-3 text-xs font-semibold text-emerald-800 underline underline-offset-2"
                        aria-label={showPassword ? 'Nascondi password' : 'Mostra password'}
                        onClick={() => setShowPassword((visible) => !visible)}
                      >
                        {showPassword ? 'Nascondi' : 'Mostra'}
                      </button>
                    </span>
                  </label>
                  {notice && <p className="text-sm text-emerald-800" role="status">{notice}</p>}
                  {error && <p className="border-l-2 border-rose-600 bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">{error}</p>}
                  <button type="submit" disabled={submitting} className="min-h-12 bg-emerald-800 px-4 text-sm font-semibold text-white transition hover:bg-emerald-900 disabled:cursor-wait disabled:opacity-60">
                    {submitting ? 'Accesso in corso…' : 'Accedi'}
                  </button>
                  <button type="button" className="justify-self-center text-sm font-medium text-emerald-800 underline underline-offset-4" onClick={() => changeView('request-reset')}>
                    Password dimenticata?
                  </button>
                </form>
              </>
            )}

            {view === 'request-reset' && (
              <>
                <p className="text-sm font-medium text-emerald-800">Recupero account</p>
                <h2 className="mt-2 text-2xl font-semibold tracking-tight text-stone-950">Reimposta la password</h2>
                <p className="mt-2 text-sm leading-6 text-stone-600">Inserisci l’email o lo username associato all’account. Se i dati corrispondono, riceverai le istruzioni via email.</p>
                <form className="mt-7 grid gap-5" onSubmit={(event) => void handleRequestReset(event)}>
                  <label className="grid gap-1.5 text-sm font-medium text-stone-700">
                    Email o username
                    <input
                      autoComplete="username"
                      autoFocus
                      className="min-h-12 border border-stone-300 bg-white px-3 text-base text-stone-950 outline-none transition focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
                      value={identifier}
                      onChange={(event) => setIdentifier(event.target.value)}
                      required
                    />
                  </label>
                  {notice && <p className="border-l-2 border-emerald-700 bg-emerald-50 px-3 py-2 text-sm text-emerald-900" role="status">{notice}</p>}
                  {error && <p className="border-l-2 border-rose-600 bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">{error}</p>}
                  <button type="submit" disabled={submitting} className="min-h-12 bg-emerald-800 px-4 text-sm font-semibold text-white transition hover:bg-emerald-900 disabled:cursor-wait disabled:opacity-60">
                    {submitting ? 'Invio in corso…' : 'Invia le istruzioni'}
                  </button>
                  <button type="button" className="justify-self-center text-sm font-medium text-stone-600 underline underline-offset-4" onClick={() => changeView('login')}>
                    Torna al login
                  </button>
                </form>
              </>
            )}

            {view === 'confirm-reset' && (
              <>
                <p className="text-sm font-medium text-emerald-800">Sicurezza account</p>
                <h2 className="mt-2 text-2xl font-semibold tracking-tight text-stone-950">Crea una nuova password</h2>
                <p className="mt-2 text-sm leading-6 text-stone-600">Usa il link ricevuto via email o inserisci il codice di ripristino. La password deve avere almeno 12 caratteri e includere tre categorie tra lettere, numeri e simboli.</p>
                <form className="mt-7 grid gap-5" onSubmit={(event) => void handleConfirmReset(event)}>
                  <label className="grid gap-1.5 text-sm font-medium text-stone-700">
                    Codice di ripristino
                    <input
                      autoComplete="one-time-code"
                      autoFocus={!initialToken}
                      className="min-h-12 border border-stone-300 bg-white px-3 text-base text-stone-950 outline-none transition focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
                      value={resetToken}
                      onChange={(event) => setResetToken(event.target.value)}
                      required
                    />
                  </label>
                  <label className="grid gap-1.5 text-sm font-medium text-stone-700">
                    Nuova password
                    <input
                      type="password"
                      autoComplete="new-password"
                      className="min-h-12 border border-stone-300 bg-white px-3 text-base text-stone-950 outline-none transition focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                      minLength={12}
                      maxLength={128}
                      required
                    />
                  </label>
                  <label className="grid gap-1.5 text-sm font-medium text-stone-700">
                    Conferma nuova password
                    <input
                      type="password"
                      autoComplete="new-password"
                      className="min-h-12 border border-stone-300 bg-white px-3 text-base text-stone-950 outline-none transition focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/15"
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      minLength={12}
                      maxLength={128}
                      required
                    />
                  </label>
                  {error && <p className="border-l-2 border-rose-600 bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">{error}</p>}
                  <button type="submit" disabled={submitting || !resetToken.trim()} className="min-h-12 bg-emerald-800 px-4 text-sm font-semibold text-white transition hover:bg-emerald-900 disabled:cursor-wait disabled:opacity-60">
                    {submitting ? 'Aggiornamento…' : 'Salva nuova password'}
                  </button>
                  <button type="button" className="justify-self-center text-sm font-medium text-stone-600 underline underline-offset-4" onClick={() => changeView('login')}>
                    Torna al login
                  </button>
                </form>
              </>
            )}
          </div>
          <p className="mt-5 text-center text-xs leading-5 text-stone-500">L’accesso è limitato agli account autorizzati dal titolare dell’entità.</p>
        </div>
      </section>
    </main>
  )
}
