# Web app GAS

Google Apps Script è l'unico backend dell'app. Il client React viene pubblicato
su GitHub Pages o eseguito tramite Capacitor e legge i fogli annuali associati
all'account GAS autenticato. Gli account esistenti mantengono il foglio collegato
al progetto.

## Configurazione iniziale

1. Apri il progetto Apps Script associato al file `.clasp.json` locale. Un account già configurato prima di questa versione mantiene il foglio contabile collegato; ogni account provisionato da ora in poi sceglie la propria destinazione e riceve un foglio separato.
2. Per ogni account autorizzato, in **Impostazioni progetto → Proprietà script**, aggiungi temporaneamente:
   - `APP_SETUP_USERNAME`: il nome utente scelto.
   - `APP_SETUP_PASSWORD`: una password nuova di almeno 12 caratteri.
3. Nell'editor Apps Script esegui `configureCredentials_`. La funzione crea o aggiorna solo l'account indicato e rimuove le due proprietà temporanee. Al primo accesso, le credenziali legacy vengono migrate nel foglio master e la password viene derivata con un salt univoco e HMAC-SHA256 iterato. Ripeti i passaggi 2-3 per ogni account legacy provisionato. Non inviare né salvare le password nel repository.
4. In **Impostazioni progetto → Proprietà script**, imposta `APP_GAS_OWNER_EMAIL` con l'indirizzo Google dell'account che esegue il deployment come proprietario; poi esegui `authorizeSpreadsheet_` e autorizza l'accesso a Drive e ai fogli Google. Questa proprietà evita di richiedere lo scope OAuth `userinfo.email`.
5. Pubblica da **Deploy → New deployment → Web app** con esecuzione come te. L'accesso del deployment può restare anonimo perché i metodi che leggono dati richiedono il login dell'app.
6. Imposta `VITE_API_BASE_URL` all'URL `/exec` pubblico del deployment.

La migrazione crea nel foglio master i tab `Utenti`, `Utenti_Permessi` e
`Reset_Password_Tokens` senza modificare il tab `Entita`. Puoi configurare
`APP_AUTH_PEPPER` (opzionale) come segreto stabile nelle proprietà script: non
ruotarlo senza un flusso di migrazione delle password. `APP_RESET_PASSWORD_URL`
può puntare alla pagina web del gestionale per i link di reset; se omessa viene
usato l'URL del deployment GAS. Il reset invia un token monouso valido 20 minuti
e le nuove password devono avere almeno 12 caratteri e tre categorie tra
minuscole, maiuscole, numeri e simboli.

Quando si seleziona il profilo **Azienda**, l'utente sceglie con Google OAuth
l'account e una cartella padre tramite Google Drive Picker. L'app crea in
quell'account `Gestionale contabile - username` e condivide **solo la nuova
cartella** con l'account di esecuzione GAS, necessario per le successive
operazioni. L'autorizzazione Google usa lo scope `drive.file`; l'access token
resta in memoria e non viene salvato. I dati iniziali sono vuoti.

### Struttura delle entità contabili

`Entities.js` crea una cartella radice `Gestionale Contabilita` sul Drive
dell'account di esecuzione GAS e uno spreadsheet `Index_Entita` con il foglio
`Entita` e i tab di autenticazione. Esegui `initSystem_()` dall'editor Apps
Script per inizializzare o recuperare questi riferimenti. Il foglio `Entita` contiene
`ID`, `Nome_Entita`, `Tipologia`, `Folder_ID`,
`Struttura_Spreadsheet_ID` e `Movimenti_Spreadsheet_ID`. Per aggiungere un'entità esegui
`createNewEntity({nome, tipo, codiceFiscale, partitaIva, regime}, token)` tramite
una sessione autorizzata, dove `tipo` è `Privato` o `Azienda`. Ogni entità riceve una sottocartella con uno
spreadsheet strutturale `Contabilità - [Nome Entità]` e un database movimenti
separato. Per la prima entità privata viene riutilizzato il Google Sheet
esistente chiamato `Master contabile`, se presente e non già associato a
un'entità; altrimenti viene creato un nuovo spreadsheet dei movimenti. I suoi
tab contabili sono nominati per anno.

Se l'indice usa lo schema precedente, `initSystem_()` e le API che lo leggono
eseguono la migrazione: il vecchio spreadsheet diventa il database movimenti,
i tab strutturali sono copiati nel nuovo file dedicato e i dati in
`Movimenti_PD` sono distribuiti nei tab annuali. Le copie strutturali legacy
vengono rimosse dal database movimenti solo dopo essere state copiate.
Se un indice è già stato migrato ma il record privato punta al file vuoto
anziché al `Master contabile` esistente, fai prima una copia di sicurezza, poi
esegui `linkPrivateEntityToMasterMovements_()` dall'editor Apps Script. La
funzione richiede una sola entità `Privato`, collega il Master nella colonna
`Movimenti_Spreadsheet_ID` e lo sposta nella cartella dell'entità.

Lo spazio contiene le cartelle `Contabilità`, `Fatture emesse`, `Ricevute`,
`Estratti conto`, `Spese` e `Documenti/Allegati spese`. In `Contabilità` viene
creato un foglio Google con registri annuali, fatture, note di credito, clienti,
fornitori e spese. Per le entità Azienda il foglio `Piano_Conti` viene inizializzato
con un piano generale di conti patrimoniali ed economici; le aziende esistenti
con il solo foglio vuoto ricevono il piano al successivo caricamento delle entità.
I piani già compilati non vengono modificati. Il piano è una base da adattare
all'attività, al regime fiscale e alle indicazioni del commercialista, non una
classificazione fiscale o civilistica certificata. Le operazioni dell'account
sono instradate al suo foglio; gli account provisionati successivamente hanno
spazi separati. Un account già collegato al foglio contabile prima di questa
versione mantiene i dati esistenti.

Lo spreadsheet strutturale crea anche `Cespiti_Ammortamenti`,
`Ratei_Risconti`, `Riconciliazioni_Bancarie`, `Audit_Log`, `Lock_Date` e
`Chiusure_Esercizio`. `getEntities` e gli endpoint contabili creano questi fogli
anche nelle entità legacy senza eliminare o migrare le righe esistenti. I record
operativi sono salvati come JSON nella colonna `Dettaglio_JSON`; `Audit_Log` è
append-only dalle API.

### Configurazione Google Drive Picker

1. In Google Cloud crea/seleziona un progetto, abilita **Google Drive API** e
   **Google Picker API**, e collega allo stesso progetto Cloud il progetto Apps
   Script (Impostazioni progetto → Progetto Google Cloud).
2. Configura la schermata di consenso OAuth e crea un **ID client OAuth Web**.
   Aggiungi come origini JavaScript autorizzate `https://lguermandi.github.io`
   e `http://localhost:5173` per i test locali. Se usi un dominio diverso,
   aggiungi la sua origine esatta.
3. Crea una API key, limita le API abilitate a Drive API e Picker API e limita
   i referrer HTTP a `https://lguermandi.github.io/*` e
   `http://localhost:5173/*`. L'ID client, la API key e il numero progetto sono
   identificatori pubblici, non password.
4. In GitHub → **Settings → Secrets and variables → Actions → Variables**
   crea queste variabili di repository:
   - `GOOGLE_OAUTH_CLIENT_ID`: ID client OAuth Web.
   - `GOOGLE_DRIVE_API_KEY`: API key.
   - `GOOGLE_CLOUD_PROJECT_NUMBER`: numero del progetto Cloud, usato da Picker.
5. Pubblica il workflow Pages per ricompilare il client con queste variabili.
   Dopo aver caricato il codice GAS, crea una nuova versione del deployment
   Web App: le API precedentemente non pubblicate restituiscono
   `Azione non supportata`.

La selezione Google Drive è disponibile dal browser web. Se stai usando Android
e devi ancora creare lo spazio, apri il gestionale nel browser, completa lì
l'autorizzazione e poi torna nell'app.

Per aggiornare il codice, esegui `clasp push` dalla cartella del progetto e crea una nuova versione del deployment Web App. I file `.clasp.json` e `Config.js` contengono riferimenti al progetto e ai dati personali: non aggiungerli al repository.

## API diretta per React

Il client React invia direttamente POST JSON all'URL `/exec` del deployment GAS,
con `Content-Type: text/plain;charset=utf-8` e `mode: 'cors'`. Il tipo di
contenuto semplice evita il preflight OPTIONS; `doPost` legge il JSON da
`event.postData.contents` e restituisce JSON con `ContentService.MimeType.JSON`.
La risposta del deployment è leggibile dal browser dopo il redirect GAS.

Il deployment deve includere le azioni JSON `login`, `getEntities`,
`createNewEntity`, `getWorkspaceSetupStatus`, `initializeWorkspace`,
`getCompanyProfile`, `saveCompanyProfile`, `getTransactions`,
`getTransactionHistory`, `appendTransaction`, `updateTransaction`,
`deleteTransaction`, `getAccountingModuleRecords`,
`saveAccountingModuleRecord`, `deleteAccountingModuleRecord`,
`getAccountingLockConfig`, `saveAccountingLockConfig`,
`getAccountingClosureRecords`, `saveAccountingClosureRecord`,
`getAccountingAuditLog`, `getInvoices`, `registerDocumentPayment`, `getCustomers`, `saveCustomer`,
`getRecurringInvoiceRules`, `saveRecurringInvoiceRule`,
`deleteRecurringInvoiceRule`, `getDueRecurringInvoices`, `runRecurringInvoices`,
`getRecurringInvoiceDrafts`, `deleteRecurringInvoiceDraft`,
`confirmRecurringInvoiceDraft`, `exportInvoiceDocuments`, `getCreditNotes`,
`issueCreditNote`, `getSuppliers`, `saveSupplier`, `getExpenses`, `issueExpense`
e `issueInvoice` implementate in `API.js`.

Le API contabili ricevono `spreadsheetId` (ID del file movimenti) per instradare
le registrazioni al tab dell'anno richiesto. Le letture e scritture di anagrafiche,
fatture, clienti, fornitori, note di credito e spese usano invece il file
strutturale associato. GAS risolve gli ID tramite `Index_Entita` prima di aprire
i file. Le chiamate legacy senza questo campo mantengono il comportamento
preesistente.

`getTransactionHistory` restituisce i movimenti dei fogli annuali esistenti fino
all'anno richiesto; il prospetto patrimoniale li usa per riportare i saldi di
chiusura come saldi iniziali dell'esercizio successivo.

`getAccountingModuleRecords`, `saveAccountingModuleRecord` e
`deleteAccountingModuleRecord` gestiscono cespiti, ratei/risconti e
riconciliazioni tramite il campo `module` con il nome del foglio. Le azioni
`getAccountingLockConfig`/`saveAccountingLockConfig`,
`getAccountingClosureRecords`/`saveAccountingClosureRecord` e
`getAccountingAuditLog` gestiscono periodi bloccati, chiusure e audit. La
configurazione dei blocchi e la registrazione delle chiusure richiedono
l'amministratore contabile: per impostazione predefinita è l'utente indicato da
`APP_USERNAME`; in alternativa si può configurare `ACCOUNTING_ADMIN_USERNAME`
nelle proprietà script.

`appendTransaction`, `updateTransaction`, `deleteTransaction` e
`registerDocumentPayment` controllano il Lock Date lato server usando l'entità selezionata.
`getExpenses` accetta `anno: "all"` per includere le partite passive di tutti gli esercizi.
Per intervenire su un periodo
bloccato l'API accetta `administrativeUnlock: { motivazione: "..." }` solo per
l'amministratore contabile e registra lo sblocco nell'audit log. Un flag inviato
da un utente ordinario non aggira il blocco.

Le prove GAS di persistenza, retrocompatibilità e controllo Lock Date si
eseguono con `node --test gas/AccountingModules.test.cjs`.

Dopo `clasp push`, crea una nuova versione del deployment Web App. Esegui una
volta `authorizePasswordReset_` dall'editor Apps Script per autorizzare l'invio
email. L'accesso usa le credenziali GAS configurate sopra; il token di sessione
scade dopo 30 giorni ed è revocato con **Esci** o dopo il reset della password.

Le azioni `requestPasswordReset` e `confirmPasswordReset` gestiscono il
ripristino password; la prima risponde sempre con un messaggio neutro per non
rivelare se l'account esiste. Configura `APP_RESET_PASSWORD_URL` con la pagina
web che gestirà il token `resetToken`.

Le azioni `getTaxNotificationSettings`, `saveTaxNotificationSettings` e
`sendTaxNotificationTest` gestiscono i promemoria fiscali tramite
`TaxNotifications.js`. Le preferenze email e le scadenze sono memorizzate nelle
proprietà dello script, separate per entità.

### Promemoria fiscali via email

Le notifiche fiscali sono opzionali e disattivate inizialmente. Dopo aver
pubblicato i file GAS:

1. Nell'editor Apps Script esegui una volta `authorizeTaxNotifications_` e
   autorizza l'invio email.
2. Esegui una volta `installTaxNotificationTrigger` per installare il controllo
   giornaliero alle 08:00 (fuso orario del progetto). La funzione sostituisce
   un eventuale trigger precedente dello stesso tipo.
3. Pubblica una nuova versione del deployment Web App, poi in **Tasse e
   scadenze** inserisci l'email, attiva gli avvisi e salva le preferenze e le
   scadenze. Il pulsante **Invia email di test** verifica il recapito.

Il controllo invia un solo messaggio per entità, scadenza e anno mentre questa
è nella finestra configurata. Le scadenze segnate come pagate vengono escluse.
Importi e date sono stime e vanno verificati prima del versamento.

### Audit contabile giornaliero del profilo Privato

Dopo aver pubblicato i file GAS:

1. Verifica che la proprietà script `APP_GAS_OWNER_EMAIL` contenga l'indirizzo
   email che deve ricevere gli avvisi (è la stessa proprietà usata per le
   operazioni autenticate del progetto).
2. Esegui una volta `authorizePrivateAccountingAudit_` dall'editor Apps Script
   e autorizza l'invio delle email.
3. Esegui una volta `installPrivateAccountingAuditTrigger` per installare o
   sostituire il trigger giornaliero alle 08:00, nel fuso orario del progetto.

`runDailyPrivateAccountingAudit` controlla tutte le entità di tipo `Privato` e
i relativi fogli contabili annuali. Segnala registrazioni non quadrate, valori
economici senza gestione e, quando il foglio `Piano_Conti` del Privato contiene
una mappatura di conti economici, assegnazioni mancanti o diverse dalla
mappatura. I nomi delle gestioni restano configurabili come nel registro.
Non invia email quando non trova anomalie e sopprime notifiche successive se
il dettaglio dei problemi non è cambiato; una nuova anomalia o la correzione
completa riabilita l'avviso al successivo controllo.

### Importazione Excel BG2026

`aggiornaDatiDaExcel` usa l'ID del file sorgente configurato in `Config.js`.
Puoi installare un trigger basato sul tempo, ad esempio ogni 5 o 10 minuti:
se il file non è cambiato dall'ultima importazione completata e il foglio
convertito in cache è ancora valido, l'esecuzione termina senza creare o
eliminare file. Quando il sorgente cambia, viene creata una nuova conversione
Google Sheets; la conversione precedente viene eliminata definitivamente solo
dopo la lettura e l'aggiornamento riusciti. Gli errori vengono registrati e
rilanciati; la nuova copia viene eliminata in caso di errore.

Per saltare il controllo delle modifiche, richiama
`aggiornaDatiDaExcel({ force: true })`. Le conversioni sono create nella
sottocartella `Temporanei ETL BG2026` dentro `fascicoli di bilancio`; la
funzione la crea se non esiste. La cache corrente già esistente viene spostata
in questa cartella al successivo aggiornamento o controllo.
`cleanupOldBg2026TempFiles` sposta nella stessa cartella le copie ETL attive
recenti ed elimina definitivamente quelle gestite da questo ETL più vecchie di
24 ore, sia ancora in Drive sia nel cestino. La copia registrata come cache
corrente e i file con un marker di un altro strumento vengono preservati.
Per eseguire la pulizia automaticamente, installa un trigger giornaliero per
questa funzione dalla sezione **Trigger** dell'editor Apps Script; altrimenti
eseguila manualmente.

I fogli annuali esistenti restano l'entità privata; le registrazioni aziendali
sono salvate in fogli separati `AZIENDA_<anno>`, creati al primo inserimento.
Le fatture emesse sono registrate nel foglio `Fatture` con numero progressivo
per anno, payload JSON e stato. Ogni registrazione usa la colonna B, ignorata
dal parser contabile, per l'ID idempotente. GAS valida e ricalcola importi e
scritture contabili.
I fogli `Fatture` e `Spese` mantengono lo schema esistente a otto colonne:
pagamenti e nuovi attributi sono salvati nel payload JSON, senza migrazioni di
colonne. Nei fogli contabili annuali i riferimenti a fatture e spese usano le
colonne `Documento_Tipo` e `Documento_ID`; se mancano, GAS le aggiunge in coda
all'intestazione durante la migrazione o prima di una scrittura, lasciando
inalterate le sette colonne e le righe contabili legacy.

Le regole di fatturazione ricorrente sono archiviate in `Abbonamenti_Ricorrenti`;
le bozze e le conferme di emissione in `Bozze_Fatture_Ricorrenti`. I due fogli
e `Clienti` vengono creati anche nelle entità già esistenti al caricamento delle
entità, senza modificare le righe clienti legacy. Il JSON cliente conserva tariffe
dedicate, sconto percentuale o fisso per unità e note CRM. `runRecurringInvoices`
registra le bozze maturate; le regole `auto_issue` richiedono la conferma esplicita
(`confirmAutoIssue: true` oppure `confirmRecurringInvoiceDraft`) prima
dell’emissione. Le bozze in modalità manuale possono essere emesse esplicitamente
con `confirmRecurringInvoiceDraft`. Regola e periodo sono salvati sulla fattura per
impedire duplicati. `getInvoices` accetta `anno: "all"` per la scheda CRM.

`exportInvoiceDocuments` restituisce riepiloghi di fatture, incassi e movimenti
contabili, oltre ai file PDF/XML già archiviati su Drive. L’export è paginato
(massimo 10 fatture per richiesta e 1 MB per file); file mancanti o non leggibili
sono segnalati per singolo documento e la risposta include i dati fattura per la
generazione lato client dei documenti non archiviati.

Il PDF generato è un documento di cortesia e non è una fattura elettronica XML
trasmessa al Sistema di Interscambio (SDI). Prima di usarlo per adempimenti
fiscali, verifica aliquote, ritenute, contributi e trattamento applicabile con
il commercialista; il piano dei conti aziendale va configurato nelle
Impostazioni.

## Registrazioni offline Android

La web app salva ogni nuova scrittura in IndexedDB tramite Dexie prima di
tentare la sincronizzazione, con stato `pending`, entità e anno. Quando il
plugin Capacitor Network segnala il ritorno online, il browser torna online,
l'app rientra in primo piano o viene effettuato il login GAS, le scritture
pending vengono inviate in ordine direttamente a GAS. Dopo la conferma
diventano `synced`; in caso di errore restano in coda per un tentativo
successivo. Lo stesso ID usato come chiave locale è conservato nella colonna B
del foglio, rendendo il retry idempotente.

Il login è richiesto solo per sincronizzare, non per inserire offline. La coda
resta sul dispositivo finché non viene sincronizzata; cancellare i dati
dell'app o del browser prima del sync può eliminarla. Dopo aver aggiunto o
aggiornato plugin nativi, esegui `npx cap sync android` da `apps/web`.

## Protezioni

- La pagina GAS legacy usa `google.script.run`; React usa le stesse azioni JSON
  POST via `/exec`. Le operazioni contabili richiedono entrambe un token di
  sessione non condiviso nell'URL.
- Le sessioni casuali scadono dopo 30 giorni e vengono revocate con **Esci** o
  al reset della password. Dopo cinque errori consecutivi il login è bloccato
  per 15 minuti.
- Le credenziali GAS non sono persistite nel client; il token di sessione resta in memoria.
  Le scritture offline sono invece conservate localmente in IndexedDB fino alla
  sincronizzazione.
- Le password sono salvate come hash HMAC-SHA256 iterato per almeno 60.000
  iterazioni, con salt casuale univoco per account e pepper script opzionale.
- Ogni richiesta JSON è autorizzata lato server per entità e permesso; gli
  utenti legacy vengono migrati come proprietari per mantenere l'accesso
  esistente. `payroll.read_self` filtra i cedolini sul server tramite CF
  associato al collaboratore.
- Le risposte contabili non sono memorizzate nella cache.
- Il deployment esegue come proprietario: proteggi l'accesso editor al progetto
  Apps Script e al foglio Google.
