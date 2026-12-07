const RECURRING_RULE_HEADERS_ = ['ID', 'Cliente_ID', 'Stato', 'Dettaglio JSON'];
const RECURRING_DRAFT_HEADERS_ = ['ID', 'Cliente_ID', 'Regola_ID', 'Periodo', 'Stato', 'Dettaglio JSON'];
const RECURRING_FREQUENCY_MONTHS_ = {
  monthly: 1,
  quarterly: 3,
  semiannual: 6,
  annual: 12
};

function getRecurringInvoiceRules_(token, spreadsheetId) {
  requireSession_(token);
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  const sheet = getOrCreateSheet_(spreadsheet, 'Abbonamenti_Ricorrenti', RECURRING_RULE_HEADERS_);
  if (sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, 4).getValues()
    .map(row => JSON.parse(row[3]))
    .sort((left, right) => String(left.cliente && left.cliente.ragioneSociale || '')
      .localeCompare(String(right.cliente && right.cliente.ragioneSociale || ''), 'it'));
}

function saveRecurringInvoiceRule_(token, source, spreadsheetId) {
  requireSession_(token);
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  const rule = normalizeRecurringInvoiceRule_(source, spreadsheet);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getOrCreateSheet_(spreadsheet, 'Abbonamenti_Ricorrenti', RECURRING_RULE_HEADERS_);
    const lastRow = sheet.getLastRow();
    const ids = lastRow < 2 ? [] : sheet.getRange(2, 1, lastRow - 1, 1).getValues().flat();
    const existingIndex = ids.indexOf(rule.id);
    const rowIndex = existingIndex < 0 ? lastRow + 1 : existingIndex + 2;
    sheet.getRange(rowIndex, 1, 1, 4).setValues([[
      rule.id, rule.clientId, rule.status, JSON.stringify(rule)
    ]]);
    SpreadsheetApp.flush();
    return rule;
  } finally {
    lock.releaseLock();
  }
}

function deleteRecurringInvoiceRule_(token, ruleId, spreadsheetId) {
  requireSession_(token);
  const id = String(ruleId || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('Identificativo regola ricorrente non valido.');
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getOrCreateSheet_(spreadsheet, 'Abbonamenti_Ricorrenti', RECURRING_RULE_HEADERS_);
    const lastRow = sheet.getLastRow();
    const ids = lastRow < 2 ? [] : sheet.getRange(2, 1, lastRow - 1, 1).getValues().flat();
    const index = ids.indexOf(id);
    if (index < 0) throw new Error('La regola ricorrente non è stata trovata.');
    if (getRecurringDraftRecords_(spreadsheet)
      .some(draft => draft.ruleId === id && draft.status !== 'scartata')) {
      throw new Error('La regola ha bozze ricorrenti da gestire prima dell’eliminazione.');
    }
    sheet.deleteRow(index + 2);
    SpreadsheetApp.flush();
    return { deleted: true, id: id };
  } finally {
    lock.releaseLock();
  }
}

function normalizeRecurringInvoiceRule_(source, spreadsheet) {
  const rule = source || {};
  const id = String(rule.id || '');
  const clientId = String(rule.clientId || '');
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f-]{36}$/i.test(clientId)) {
    throw new Error('Identificativo della regola o del cliente non valido.');
  }
  const clientsSheet = getOrCreateSheet_(spreadsheet, 'Clienti', ['ID', 'Dettaglio JSON']);
  const clientRow = findBusinessDocumentRow_(clientsSheet, clientId);
  if (!clientRow) throw new Error('Il cliente della regola ricorrente non è stato trovato.');
  const client = JSON.parse(clientsSheet.getRange(clientRow, 2).getValue());
  const frequency = String(rule.frequency || '');
  if (!Object.prototype.hasOwnProperty.call(RECURRING_FREQUENCY_MONTHS_, frequency)) {
    throw new Error('Frequenza della fatturazione ricorrente non valida.');
  }
  const issueDay = Number(rule.issueDay);
  if (!Number.isInteger(issueDay) || issueDay < 1 || issueDay > 31) {
    throw new Error('Il giorno di emissione deve essere compreso tra 1 e 31.');
  }
  const startDate = String(rule.startDate || '');
  if (!isValidIsoDate_(startDate)) throw new Error('Data di inizio della regola ricorrente non valida.');
  const endDate = rule.endDate ? String(rule.endDate) : '';
  if (endDate && (!isValidIsoDate_(endDate) || endDate < startDate)) {
    throw new Error('Data di fine della regola ricorrente non valida.');
  }
  const maxOccurrences = rule.maxOccurrences === undefined || rule.maxOccurrences === null || rule.maxOccurrences === ''
    ? undefined
    : Number(rule.maxOccurrences);
  if (maxOccurrences !== undefined && (!Number.isInteger(maxOccurrences) || maxOccurrences < 1)) {
    throw new Error('Il numero massimo di occorrenze deve essere un intero positivo.');
  }
  const status = String(rule.status || '');
  if (!['active', 'paused', 'completed'].includes(status)) throw new Error('Stato della regola ricorrente non valido.');
  const generationMode = String(rule.generationMode || '');
  if (!['draft', 'auto_issue'].includes(generationMode)) throw new Error('Modalità di generazione ricorrente non valida.');
  const sourceLines = rule.linee;
  if (!Array.isArray(sourceLines) || sourceLines.length < 1 || sourceLines.length > 100) {
    throw new Error('La regola ricorrente deve contenere da 1 a 100 righe.');
  }
  const lineIds = new Set();
  const linee = sourceLines.map(line => {
    const lineId = String(line && line.id || '');
    const descrizione = sanitizeString_(line && line.descrizione);
    const quantita = Number(line && line.quantita);
    const prezzoUnitario = Number(line && line.prezzoUnitario);
    const revenueAccount = sanitizeString_(line && line.revenueAccount);
    const atecoCode = sanitizeString_(line && line.atecoCode);
    const vatRate = Number(line && line.vatRate);
    const discountPercent = line && line.discountPercent === undefined
      ? undefined
      : Number(line && line.discountPercent);
    if (!lineId || lineIds.has(lineId) || !descrizione || !revenueAccount || !atecoCode) {
      throw new Error('Ogni riga ricorrente deve avere ID, descrizione, conto ricavo e codice ATECO univoci.');
    }
    lineIds.add(lineId);
    if (!isFinite(quantita) || quantita <= 0 || !isFinite(prezzoUnitario) || prezzoUnitario < 0) {
      throw new Error('Quantità o prezzo della riga ricorrente non valido.');
    }
    if (!isFinite(vatRate) || vatRate < 0 || vatRate > 100) {
      throw new Error('Aliquota IVA della riga ricorrente non valida.');
    }
    if (discountPercent !== undefined
      && (!isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100)) {
      throw new Error('Sconto percentuale della riga ricorrente non valido.');
    }
    return {
      id: lineId,
      descrizione: descrizione,
      quantita: quantita,
      prezzoUnitario: Math.round(prezzoUnitario * 100) / 100,
      revenueAccount: revenueAccount,
      atecoCode: atecoCode,
      vatRate: vatRate,
      discountPercent: discountPercent
    };
  });
  const netSubtotalCents = linee.reduce((sum, line) => {
    const baseCents = Math.round(line.prezzoUnitario * 100);
    const discountCents = line.discountPercent === undefined
      ? 0
      : Math.min(baseCents, Math.round(baseCents * line.discountPercent / 100));
    return sum + Math.round((baseCents - discountCents) * line.quantita);
  }, 0);
  if (netSubtotalCents <= 0) throw new Error('Il totale netto delle righe ricorrenti deve essere maggiore di zero.');
  const sourceAccounts = rule.conti || {};
  const conti = {
    clienti: sanitizeString_(sourceAccounts.clienti),
    ricavi: sanitizeString_(sourceAccounts.ricavi),
    iva: sanitizeString_(sourceAccounts.iva),
    ritenute: sanitizeString_(sourceAccounts.ritenute),
    cassa: sanitizeString_(sourceAccounts.cassa),
    gestione: sanitizeString_(sourceAccounts.gestione),
    bollo: sanitizeString_(sourceAccounts.bollo),
    incassi: sanitizeString_(sourceAccounts.incassi),
    costi: sanitizeString_(sourceAccounts.costi),
    ivaCredito: sanitizeString_(sourceAccounts.ivaCredito),
    fornitori: sanitizeString_(sourceAccounts.fornitori),
    ivaAutofatture: sanitizeString_(sourceAccounts.ivaAutofatture)
  };
  if (['clienti', 'ricavi', 'iva', 'ritenute', 'cassa', 'gestione'].some(key => !conti[key])) {
    throw new Error('Mappatura contabile della regola ricorrente incompleta.');
  }
  const regimeFiscale = sanitizeString_(rule.regimeFiscale);
  if (!regimeFiscale) throw new Error('Regime fiscale della regola ricorrente obbligatorio.');
  const aliquotaCassa = rule.aliquotaCassa === undefined ? 0 : Number(rule.aliquotaCassa);
  const aliquotaRitenuta = rule.aliquotaRitenuta === undefined ? 0 : Number(rule.aliquotaRitenuta);
  if (![aliquotaCassa, aliquotaRitenuta].every(rate => isFinite(rate) && rate >= 0 && rate <= 100)) {
    throw new Error('Aliquota previdenziale o ritenuta della regola non valida.');
  }
  const contributionType = ['gestione_separata', 'cassa_previdenziale'].includes(rule.contributionType)
    ? rule.contributionType
    : undefined;
  const contributionCode = sanitizeString_(rule.contributionCode);
  if (aliquotaCassa > 0 && !contributionType) {
    throw new Error('Seleziona il tipo di rivalsa previdenziale della regola ricorrente.');
  }
  if (aliquotaCassa > 0 && contributionType === 'cassa_previdenziale' && !contributionCode) {
    throw new Error('Indica il codice della cassa previdenziale della regola ricorrente.');
  }
  const paymentSource = rule.pagamento || {};
  const paymentDueDate = String(paymentSource.scadenza || '');
  if (paymentDueDate && !isValidIsoDate_(paymentDueDate)) throw new Error('Scadenza pagamento della regola non valida.');
  const stampDuty = rule.marcaDaBollo || {};
  const stampDutyAmount = Number(stampDuty.importo || 2);
  if (!isFinite(stampDutyAmount) || stampDutyAmount <= 0) {
    throw new Error('Importo della marca da bollo della regola non valido.');
  }
  const documentType = sanitizeString_(rule.documentType) || 'TD01';
  if (!/^(TD01|TD02|TD03|TD06|TD07|TD08|TD09|TD10|TD20|TD21|TD22|TD23|TD24|TD25|TD26|TD27|TD28|TD29)$/.test(documentType)) {
    throw new Error('Tipo documento non valido per una regola ricorrente attiva.');
  }

  return {
    id: id,
    clientId: clientId,
    cliente: client,
    frequency: frequency,
    issueDay: issueDay,
    startDate: startDate,
    endDate: endDate || undefined,
    maxOccurrences: maxOccurrences,
    status: status,
    linee: linee,
    revenueAccount: sanitizeString_(rule.revenueAccount),
    atecoCode: sanitizeString_(rule.atecoCode),
    regimeFiscale: regimeFiscale,
    documentType: documentType,
    bolloRiaddebitatoAlCliente: rule.bolloRiaddebitatoAlCliente === true,
    marcaDaBollo: rule.marcaDaBollo ? {
      addebitata: stampDuty.addebitata === true,
      dovuta: stampDuty.dovuta === undefined ? undefined : stampDuty.dovuta === true,
      importo: stampDutyAmount,
      identificativo: sanitizeString_(stampDuty.identificativo)
    } : undefined,
    aliquotaCassa: aliquotaCassa,
    contributionType: contributionType,
    contributionCode: contributionCode,
    ritenutaAttiva: rule.ritenutaAttiva === true,
    aliquotaRitenuta: aliquotaRitenuta,
    note: sanitizeString_(rule.note),
    conti: conti,
    pagamento: {
      metodo: sanitizeString_(paymentSource.metodo),
      scadenza: paymentDueDate,
      incassata: false
    },
    generationMode: generationMode
  };
}

function isValidIsoDate_(value) {
  const text = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(text + 'T00:00:00.000Z');
  return !isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

function getDueRecurringInvoicesForSession_(token, asOfDate, spreadsheetId) {
  requireSession_(token);
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  const rules = getRecurringRulesForSpreadsheet_(spreadsheet);
  const existing = getRecurringOccurrencesForSpreadsheet_(spreadsheet);
  return getDueRecurringInvoices_(rules, existing, asOfDate || new Date().toISOString().slice(0, 10));
}

function getDueRecurringInvoices_(rules, existingInvoices, asOfDate) {
  const asOf = String(asOfDate || '');
  if (!isValidIsoDate_(asOf)) throw new Error('Data di riferimento delle ricorrenze non valida.');
  const asOfYear = Number(asOf.slice(0, 4));
  const asOfMonth = Number(asOf.slice(5, 7));
  const asOfMonthIndex = asOfYear * 12 + asOfMonth - 1;
  const existing = new Set((existingInvoices || []).map(invoice => (
    invoice.recurringRuleId && invoice.recurringPeriod
      ? invoice.recurringRuleId + '|' + invoice.recurringPeriod
      : ''
  )));
  const due = [];

  (rules || []).forEach(rule => {
    if (rule.status !== 'active') return;
    if (!rule.id || !rule.clientId || !isValidIsoDate_(rule.startDate)
      || !Object.prototype.hasOwnProperty.call(RECURRING_FREQUENCY_MONTHS_, rule.frequency)
      || !Number.isInteger(Number(rule.issueDay)) || Number(rule.issueDay) < 1 || Number(rule.issueDay) > 31) {
      throw new Error('Configurazione della regola ricorrente non valida: ' + String(rule.id || 'ID mancante'));
    }
    if (rule.endDate && (!isValidIsoDate_(rule.endDate) || rule.endDate < rule.startDate)) {
      throw new Error('Data di fine della regola ricorrente non valida: ' + rule.id);
    }
    if (rule.maxOccurrences !== undefined && rule.maxOccurrences !== null
      && (!Number.isInteger(Number(rule.maxOccurrences)) || Number(rule.maxOccurrences) < 1)) {
      throw new Error('Numero massimo di occorrenze non valido: ' + rule.id);
    }
    if (!['draft', 'auto_issue'].includes(rule.generationMode)
      || !Array.isArray(rule.linee) || !rule.linee.length) {
      throw new Error('Contenuto della regola ricorrente non valido: ' + rule.id);
    }
    const startMonthIndex = Number(rule.startDate.slice(0, 4)) * 12
      + Number(rule.startDate.slice(5, 7)) - 1;
    const interval = RECURRING_FREQUENCY_MONTHS_[rule.frequency];
    const lastInterval = Math.floor((asOfMonthIndex - startMonthIndex) / interval);
    let occurrenceCount = 0;
    for (let index = 0; index <= lastInterval; index += 1) {
      const monthIndex = startMonthIndex + index * interval;
      const year = Math.floor(monthIndex / 12);
      const month = monthIndex % 12;
      const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      const day = Math.min(Number(rule.issueDay), lastDay);
      const issueDate = String(year).padStart(4, '0') + '-'
        + String(month + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0');
      if (issueDate < rule.startDate) continue;
      if (rule.endDate && issueDate > rule.endDate) break;
      occurrenceCount += 1;
      if (rule.maxOccurrences !== undefined && rule.maxOccurrences !== null
        && occurrenceCount > Number(rule.maxOccurrences)) break;
      if (issueDate > asOf) continue;
      const period = issueDate.slice(0, 7);
      if (existing.has(rule.id + '|' + period)) continue;
      due.push({
        ruleId: rule.id,
        period: period,
        issueDate: issueDate,
        generationMode: rule.generationMode,
        invoice: buildRecurringInvoiceDraft_(rule, period, issueDate)
      });
    }
  });
  return due.sort((left, right) => left.issueDate.localeCompare(right.issueDate)
    || left.ruleId.localeCompare(right.ruleId));
}

function buildRecurringInvoiceDraft_(rule, period, issueDate) {
  const lines = rule.linee.map(line => {
    const baseCents = Math.round((Number(line.prezzoUnitario) + Number.EPSILON) * 100);
    const discountPercent = line.discountPercent === undefined ? undefined : Number(line.discountPercent);
    const discountCents = discountPercent === undefined
      ? 0
      : Math.min(baseCents, Math.round(baseCents * discountPercent / 100));
    return {
      id: line.id,
      descrizione: line.descrizione,
      quantita: Number(line.quantita),
      prezzoBaseUnitario: baseCents / 100,
      prezzoUnitario: (baseCents - discountCents) / 100,
      scontoPercentuale: discountPercent,
      scontoUnitario: discountCents ? discountCents / 100 : undefined,
      originePrezzo: 'manuale',
      aliquotaIva: Number(line.vatRate),
      revenueAccount: line.revenueAccount,
      atecoCode: line.atecoCode
    };
  });
  const firstLine = rule.linee[0] || {};
  return {
    data: issueDate,
    documentType: rule.documentType || 'TD01',
    revenueAccount: rule.revenueAccount || firstLine.revenueAccount || rule.conti.ricavi,
    atecoCode: rule.atecoCode || firstLine.atecoCode || '',
    regimeFiscale: rule.regimeFiscale,
    contributionType: rule.contributionType,
    contributionCode: rule.contributionCode,
    ritenutaAttiva: rule.ritenutaAttiva === true,
    bolloRiaddebitatoAlCliente: rule.bolloRiaddebitatoAlCliente === true,
    payments: [],
    recurringRuleId: rule.id,
    recurringPeriod: period,
    cliente: Object.assign({}, rule.cliente, { id: rule.clientId }),
    linee: lines,
    aliquotaIva: firstLine.vatRate === undefined ? 0 : Number(firstLine.vatRate),
    aliquotaCassa: Number(rule.aliquotaCassa || 0),
    aliquotaRitenuta: Number(rule.aliquotaRitenuta || 0),
    note: rule.note || '',
    conti: Object.assign({}, rule.conti),
    pagamento: rule.pagamento ? Object.assign({}, rule.pagamento, { incassata: false }) : undefined,
    marcaDaBollo: rule.marcaDaBollo ? Object.assign({}, rule.marcaDaBollo) : undefined
  };
}

function runRecurringInvoices_(token, asOfDate, confirmAutoIssue, spreadsheetId) {
  requireSession_(token);
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  const lock = LockService.getScriptLock();
  const createdDrafts = [];
  const errors = [];
  lock.waitLock(10000);
  try {
    const rules = getRecurringRulesForSpreadsheet_(spreadsheet);
    const existing = getRecurringOccurrencesForSpreadsheet_(spreadsheet);
    const due = getDueRecurringInvoices_(rules, existing, asOfDate || new Date().toISOString().slice(0, 10));
    const draftSheet = getOrCreateSheet_(spreadsheet, 'Bozze_Fatture_Ricorrenti', RECURRING_DRAFT_HEADERS_);
    due.forEach(occurrence => {
      try {
        const sourceInvoice = Object.assign({}, occurrence.invoice, { id: Utilities.getUuid() });
        const invoice = normalizeInvoice_(sourceInvoice);
        const draft = {
          id: invoice.id,
          clientId: occurrence.invoice.cliente.id,
          ruleId: occurrence.ruleId,
          period: occurrence.period,
          status: occurrence.generationMode === 'draft' ? 'bozza' : 'in_attesa_conferma',
          generationMode: occurrence.generationMode,
          error: '',
          invoice: invoice
        };
        draftSheet.appendRow([
          draft.id, draft.clientId, draft.ruleId, draft.period, draft.status, JSON.stringify(draft)
        ]);
        createdDrafts.push(draft);
      } catch (error) {
        errors.push({
          ruleId: occurrence.ruleId,
          period: occurrence.period,
          message: error && error.message ? error.message : 'Creazione della bozza ricorrente non riuscita.'
        });
      }
    });
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  const issuedInvoices = [];
  if (confirmAutoIssue === true) {
    getRecurringDraftRecords_(spreadsheet)
      .filter(draft => draft.generationMode === 'auto_issue'
        && ['in_attesa_conferma', 'errore_emissione'].includes(draft.status))
      .forEach(draft => {
        try {
          issuedInvoices.push(confirmRecurringInvoiceDraft_(token, draft.id, spreadsheetId));
        } catch (error) {
          errors.push({
            draftId: draft.id,
            ruleId: draft.ruleId,
            period: draft.period,
            message: error && error.message ? error.message : 'Emissione della fattura ricorrente non riuscita.'
          });
        }
      });
  }
  return { createdDrafts: createdDrafts, issuedInvoices: issuedInvoices, errors: errors };
}

function getRecurringInvoiceDrafts_(token, spreadsheetId) {
  requireSession_(token);
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  return getRecurringDraftRecords_(spreadsheet);
}

function deleteRecurringInvoiceDraft_(token, draftId, spreadsheetId) {
  requireSession_(token);
  const id = String(draftId || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('Identificativo bozza ricorrente non valido.');
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getOrCreateSheet_(spreadsheet, 'Bozze_Fatture_Ricorrenti', RECURRING_DRAFT_HEADERS_);
    const rowIndex = findRecurringDraftRow_(sheet, id);
    if (!rowIndex) throw new Error('La bozza ricorrente non è stata trovata.');
    const draft = JSON.parse(sheet.getRange(rowIndex, 6).getValue());
    if (draft.status === 'in_emissione') throw new Error('La bozza è in fase di emissione e non può essere eliminata.');
    draft.status = 'scartata';
    draft.error = '';
    writeRecurringDraft_(sheet, rowIndex, draft);
    SpreadsheetApp.flush();
    return { deleted: true, id: id, skippedPeriod: draft.period };
  } finally {
    lock.releaseLock();
  }
}

function confirmRecurringInvoiceDraft_(token, draftId, spreadsheetId) {
  requireSession_(token);
  const id = String(draftId || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('Identificativo bozza ricorrente non valido.');
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  const lock = LockService.getScriptLock();
  let draft;
  let rowIndex;
  lock.waitLock(10000);
  try {
    const sheet = getOrCreateSheet_(spreadsheet, 'Bozze_Fatture_Ricorrenti', RECURRING_DRAFT_HEADERS_);
    rowIndex = findRecurringDraftRow_(sheet, id);
    if (!rowIndex) throw new Error('La bozza ricorrente non è stata trovata.');
    draft = JSON.parse(sheet.getRange(rowIndex, 6).getValue());
    const awaitingAutomaticIssue = draft.generationMode === 'auto_issue'
      && ['in_attesa_conferma', 'errore_emissione'].includes(draft.status);
    const awaitingManualIssue = draft.generationMode === 'draft'
      && ['bozza', 'errore_emissione'].includes(draft.status);
    if (!awaitingAutomaticIssue && !awaitingManualIssue) {
      throw new Error('La bozza non è disponibile per l’emissione.');
    }
    draft.status = 'in_emissione';
    draft.error = '';
    writeRecurringDraft_(sheet, rowIndex, draft);
  } finally {
    lock.releaseLock();
  }

  try {
    const issued = issueInvoice_(token, draft.invoice, spreadsheetId);
    removeRecurringInvoiceDraftByInvoice_(spreadsheet, draft.invoice);
    SpreadsheetApp.flush();
    return issued;
  } catch (error) {
    const retryLock = LockService.getScriptLock();
    retryLock.waitLock(10000);
    try {
      const sheet = getOrCreateSheet_(spreadsheet, 'Bozze_Fatture_Ricorrenti', RECURRING_DRAFT_HEADERS_);
      const currentRow = findRecurringDraftRow_(sheet, id);
      if (currentRow) {
        draft.status = 'errore_emissione';
        draft.error = error && error.message ? String(error.message) : 'Emissione non riuscita.';
        writeRecurringDraft_(sheet, currentRow, draft);
      }
    } finally {
      retryLock.releaseLock();
    }
    throw error;
  }
}

function getRecurringRulesForSpreadsheet_(spreadsheet) {
  const sheet = getOrCreateSheet_(spreadsheet, 'Abbonamenti_Ricorrenti', RECURRING_RULE_HEADERS_);
  if (sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, 4).getValues()
    .map(row => JSON.parse(row[3]));
}

function getRecurringOccurrencesForSpreadsheet_(spreadsheet) {
  const invoicesSheet = getOrCreateSheet_(spreadsheet, 'Fatture', [
    'ID', 'Anno', 'Numero', 'Data', 'Cliente', 'Totale', 'Stato', 'Dettaglio JSON'
  ]);
  const invoices = invoicesSheet.getLastRow() < 2
    ? []
    : invoicesSheet.getRange(2, 1, invoicesSheet.getLastRow() - 1, 8).getValues()
      .map(row => JSON.parse(row[7]));
  return invoices.concat(getRecurringDraftRecords_(spreadsheet, true).map(draft => draft.invoice));
}

function getRecurringDraftRecords_(spreadsheet, includeDiscarded) {
  const sheet = getOrCreateSheet_(spreadsheet, 'Bozze_Fatture_Ricorrenti', RECURRING_DRAFT_HEADERS_);
  if (sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, 6).getValues()
    .map(row => JSON.parse(row[5]))
    .filter(draft => includeDiscarded || draft.status !== 'scartata')
    .sort((left, right) => String(left.invoice && left.invoice.data || '')
      .localeCompare(String(right.invoice && right.invoice.data || '')));
}

function findRecurringDraftRow_(sheet, id) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;
  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues().flat();
  const index = ids.indexOf(id);
  return index < 0 ? 0 : index + 2;
}

function writeRecurringDraft_(sheet, rowIndex, draft) {
  sheet.getRange(rowIndex, 1, 1, 6).setValues([[
    draft.id, draft.clientId, draft.ruleId, draft.period, draft.status, JSON.stringify(draft)
  ]]);
}

function findRecurringInvoiceRow_(sheet, ruleId, period) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;
  const rows = sheet.getRange(2, 1, lastRow - 1, 8).getValues();
  const index = rows.findIndex(row => {
    const invoice = JSON.parse(row[7]);
    return invoice.recurringRuleId === ruleId && invoice.recurringPeriod === period;
  });
  return index < 0 ? 0 : index + 2;
}

function removeRecurringInvoiceDraftByInvoice_(spreadsheet, invoice) {
  if (!invoice || !invoice.recurringRuleId || !invoice.recurringPeriod) return;
  const sheet = getOrCreateSheet_(spreadsheet, 'Bozze_Fatture_Ricorrenti', RECURRING_DRAFT_HEADERS_);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
  const rows = sheet.getRange(2, 1, lastRow - 1, 6).getValues();
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const draft = JSON.parse(rows[index][5]);
    if (draft.id === invoice.id
      || (draft.ruleId === invoice.recurringRuleId && draft.period === invoice.recurringPeriod)) {
      sheet.deleteRow(index + 2);
    }
  }
}
