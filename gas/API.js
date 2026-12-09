function doGet() {
  return HtmlService.createTemplateFromFile('index')
    .evaluate()
    .setTitle('Dashboard Contabilità')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function doPost(event) {
  let action = '';
  try {
    const payload = JSON.parse(event.postData.contents || '{}');
    action = payload.action;
    authorizeApiAction_(payload);
    let data;

    if (payload.action === 'login') {
      data = login(payload.identifier || payload.username, payload.password);
    } else if (payload.action === 'requestPasswordReset') {
      data = requestPasswordReset(payload);
    } else if (payload.action === 'confirmPasswordReset') {
      data = confirmPasswordReset(payload);
    } else if (payload.action === 'getWorkspaceSetupStatus') {
      data = getWorkspaceSetupStatus_(payload.token);
    } else if (payload.action === 'initializeWorkspace') {
      data = initializeWorkspace_(payload.token, payload.workspaceFolder);
    } else if (payload.action === 'getEntities') {
      data = getEntities(payload.token);
    } else if (payload.action === 'createNewEntity') {
      data = createNewEntity(payload.datiEntita, payload.token);
    } else if (payload.action === 'getCompanyProfile') {
      data = getCompanyProfile_(payload.token, payload.spreadsheetId);
    } else if (payload.action === 'saveCompanyProfile') {
      data = saveCompanyProfile_(payload.token, payload.profile, payload.spreadsheetId);
    } else if (payload.action === 'getTaxNotificationSettings') {
      data = getTaxNotificationSettings_(payload.token, payload.spreadsheetId);
    } else if (payload.action === 'saveTaxNotificationSettings') {
      data = saveTaxNotificationSettings_(payload.token, payload.spreadsheetId, payload.entityId, payload.entityName, payload.calendarYear, payload.settings, payload.deadlines);
    } else if (payload.action === 'sendTaxNotificationTest') {
      data = sendTaxNotificationTest_(payload.token, payload.spreadsheetId, payload.entityName, payload.settings, payload.dashboardUrl);
    } else if (payload.action === 'logout') {
      logout(payload.token);
      data = { loggedOut: true };
    } else if (payload.action === 'getTransactions') {
      data = getTransactions_(payload.token, payload.anno, payload.entity, payload.spreadsheetId);
    } else if (payload.action === 'getChartOfAccounts') {
      data = getChartOfAccounts_(payload.token, payload.spreadsheetId);
    } else if (payload.action === 'getTransactionHistory') {
      data = getTransactionHistory_(payload.token, payload.anno, payload.entity, payload.spreadsheetId);
    } else if (payload.action === 'appendTransaction') {
      data = appendTransaction_(payload.token, payload.transaction, payload.entity, payload.spreadsheetId, payload.administrativeUnlock);
    } else if (payload.action === 'updateTransaction') {
      data = updateTransaction_(payload.token, payload.transaction, payload.entity, payload.spreadsheetId, payload.administrativeUnlock);
    } else if (payload.action === 'deleteTransaction') {
      data = deleteTransaction_(payload.token, payload.transactionId, payload.entity, payload.spreadsheetId, payload.administrativeUnlock);
    } else if (payload.action === 'getAccountingModuleRecords') {
      data = getAccountingModuleRecords_(payload.token, payload.module, payload.spreadsheetId);
    } else if (payload.action === 'saveAccountingModuleRecord') {
      data = saveAccountingModuleRecord_(payload.token, payload.module, payload.record, payload.spreadsheetId);
    } else if (payload.action === 'deleteAccountingModuleRecord') {
      data = deleteAccountingModuleRecord_(payload.token, payload.module, payload.recordId, payload.spreadsheetId);
    } else if (payload.action === 'getAccountingLockConfig') {
      data = getAccountingLockConfig_(payload.token, payload.spreadsheetId);
    } else if (payload.action === 'saveAccountingLockConfig') {
      data = saveAccountingLockConfig_(payload.token, payload.config, payload.spreadsheetId);
    } else if (payload.action === 'getAccountingClosureRecords') {
      data = getAccountingClosureRecords_(payload.token, payload.spreadsheetId);
    } else if (payload.action === 'saveAccountingClosureRecord') {
      data = saveAccountingClosureRecord_(payload.token, payload.record, payload.spreadsheetId);
    } else if (payload.action === 'getAccountingAuditLog') {
      data = getAccountingAuditLog_(payload.token, payload.spreadsheetId);
    } else if (payload.action === 'getInvoices') {
      data = getInvoices_(payload.token, payload.anno, payload.spreadsheetId);
    } else if (payload.action === 'registerDocumentPayment') {
      data = registerDocumentPayment_(payload.token, payload.documentType, payload.documentId, payload.payment, payload.spreadsheetId, payload.administrativeUnlock);
    } else if (payload.action === 'getCustomers') {
      data = getCustomers_(payload.token, payload.spreadsheetId);
    } else if (payload.action === 'saveCustomer') {
      data = saveCustomer_(payload.token, payload.customer, payload.spreadsheetId);
    } else if (payload.action === 'getRecurringInvoiceRules') {
      data = getRecurringInvoiceRules_(payload.token, payload.spreadsheetId);
    } else if (payload.action === 'saveRecurringInvoiceRule') {
      data = saveRecurringInvoiceRule_(payload.token, payload.rule, payload.spreadsheetId);
    } else if (payload.action === 'deleteRecurringInvoiceRule') {
      data = deleteRecurringInvoiceRule_(payload.token, payload.ruleId, payload.spreadsheetId);
    } else if (payload.action === 'getDueRecurringInvoices') {
      data = getDueRecurringInvoicesForSession_(payload.token, payload.asOfDate, payload.spreadsheetId);
    } else if (payload.action === 'runRecurringInvoices') {
      data = runRecurringInvoices_(payload.token, payload.asOfDate, payload.confirmAutoIssue, payload.spreadsheetId);
    } else if (payload.action === 'getRecurringInvoiceDrafts') {
      data = getRecurringInvoiceDrafts_(payload.token, payload.spreadsheetId);
    } else if (payload.action === 'deleteRecurringInvoiceDraft') {
      data = deleteRecurringInvoiceDraft_(payload.token, payload.draftId, payload.spreadsheetId);
    } else if (payload.action === 'confirmRecurringInvoiceDraft') {
      data = confirmRecurringInvoiceDraft_(payload.token, payload.draftId, payload.spreadsheetId);
    } else if (payload.action === 'getCreditNotes') {
      data = getCreditNotes_(payload.token, payload.anno, payload.spreadsheetId);
    } else if (payload.action === 'issueCreditNote') {
      data = issueCreditNote_(payload.token, payload.creditNote, payload.spreadsheetId);
    } else if (payload.action === 'getSuppliers') {
      data = getSuppliers_(payload.token, payload.spreadsheetId);
    } else if (payload.action === 'saveSupplier') {
      data = saveSupplier_(payload.token, payload.supplier, payload.spreadsheetId);
    } else if (payload.action === 'getExpenses') {
      data = getExpenses_(payload.token, payload.anno, payload.spreadsheetId);
    } else if (payload.action === 'issueExpense') {
      data = issueExpense_(payload.token, payload.expense, payload.spreadsheetId);
    } else if (payload.action === 'issueInvoice') {
      data = issueInvoice_(payload.token, payload.invoice, payload.spreadsheetId);
    } else if (payload.action === 'archiveInvoice') {
      data = archiveInvoice_(payload.token, payload.invoice, payload.pdfBase64, payload.xmlText, payload.spreadsheetId);
    } else if (payload.action === 'exportInvoiceDocuments') {
      data = exportInvoiceDocuments_(payload.token, payload.options, payload.spreadsheetId);
    } else if (payload.action === 'getPayrollWorkers') {
      data = getPayrollWorkers_(payload.token, payload.spreadsheetId);
    } else if (payload.action === 'savePayrollWorker') {
      data = savePayrollWorker_(payload.token, payload.worker, payload.spreadsheetId);
    } else if (payload.action === 'getPayrollAttendance') {
      data = getPayrollAttendance_(payload.token, payload.anno, payload.mese, payload.spreadsheetId);
    } else if (payload.action === 'savePayrollAttendance') {
      data = savePayrollAttendance_(payload.token, payload.attendance, payload.spreadsheetId);
    } else if (payload.action === 'getPayslips') {
      data = getPayslips_(payload.token, payload.anno, payload.mese, payload.spreadsheetId);
    } else if (payload.action === 'savePayslip') {
      data = savePayslip_(payload.token, payload.payslip, payload.spreadsheetId);
    } else if (payload.action === 'savePayslipPdf') {
      data = savePayslipPdf_(payload.token, payload.payslip, payload.pdfBase64, payload.spreadsheetId);
    } else if (payload.action === 'savePayrollAccountingPdf') {
      data = savePayrollAccountingPdf_(payload.token, payload.anno, payload.mese, payload.pdfBase64, payload.spreadsheetId);
    } else if (payload.action === 'sendPayslipEmail') {
      data = sendPayslipEmail_(payload.token, payload.payslip, payload.pdfBase64, payload.spreadsheetId);
    } else {
      return jsonResponse_({ status: 400, error: 'Azione non supportata.' });
    }

    return jsonResponse_({ status: 200, data: data });
  } catch (error) {
    const message = error && error.message ? error.message : 'Richiesta non valida.';
    const status = message === 'SESSION_EXPIRED' || action === 'login' ? 401 : 400;
    return jsonResponse_({ status: status, error: message });
  }
}

const API_ACTION_PERMISSIONS_ = {
  getTransactions: 'ledger.read',
  getTransactionHistory: 'ledger.read',
  getChartOfAccounts: 'ledger.read',
  appendTransaction: 'ledger.write',
  updateTransaction: 'ledger.write',
  deleteTransaction: 'ledger.delete',
  getAccountingModuleRecords: 'ledger.read',
  saveAccountingModuleRecord: 'ledger.write',
  deleteAccountingModuleRecord: 'ledger.delete',
  getAccountingLockConfig: 'ledger.read',
  saveAccountingLockConfig: 'ledger.lock_close',
  getAccountingClosureRecords: 'ledger.read',
  saveAccountingClosureRecord: 'ledger.lock_close',
  getAccountingAuditLog: 'ledger.read',
  getInvoices: 'invoicing.read',
  registerDocumentPayment: 'invoicing.write',
  getCustomers: 'invoicing.read',
  saveCustomer: 'invoicing.write',
  getRecurringInvoiceRules: 'invoicing.read',
  saveRecurringInvoiceRule: 'invoicing.write',
  deleteRecurringInvoiceRule: 'invoicing.issue_delete',
  getDueRecurringInvoices: 'invoicing.read',
  runRecurringInvoices: 'invoicing.issue_delete',
  getRecurringInvoiceDrafts: 'invoicing.read',
  deleteRecurringInvoiceDraft: 'invoicing.issue_delete',
  confirmRecurringInvoiceDraft: 'invoicing.issue_delete',
  getCreditNotes: 'invoicing.read',
  issueCreditNote: 'invoicing.issue_delete',
  getSuppliers: 'invoicing.read',
  saveSupplier: 'invoicing.write',
  getExpenses: 'expenses.read',
  issueExpense: 'expenses.write',
  issueInvoice: 'invoicing.issue_delete',
  archiveInvoice: 'invoicing.issue_delete',
  exportInvoiceDocuments: 'invoicing.read',
  getPayrollWorkers: 'payroll.read_all',
  savePayrollWorker: 'payroll.write',
  getPayrollAttendance: 'payroll.read_all',
  savePayrollAttendance: 'payroll.write',
  savePayslip: 'payroll.write',
  savePayslipPdf: 'payroll.write',
  savePayrollAccountingPdf: 'payroll.write',
  sendPayslipEmail: 'payroll.write',
  getTaxNotificationSettings: 'tax.read',
  saveTaxNotificationSettings: 'tax.write',
  sendTaxNotificationTest: 'tax.write',
  saveCompanyProfile: 'settings.entity_write'
};

function authorizeApiAction_(payload) {
  if (payload.action === 'getCompanyProfile') {
    const session = requireSession_(payload.token);
    if (!payload.spreadsheetId) {
      if (session.user.legacyOwner) return;
      throw new Error(AUTH_PERMISSION_DENIED_);
    }
    const entity = getEntityRecordBySpreadsheetId_(payload.spreadsheetId);
    requireAnyEntityPermissionForEntity_(session, entity.id, [
      'ledger.read',
      'reports.read',
      'invoicing.read',
      'expenses.read',
      'payroll.read_all',
      'tax.read',
      'settings.entity_write'
    ]);
    return;
  }
  if (payload.action === 'createNewEntity') {
    const session = requireSession_(payload.token);
    requireAnyEntityPermission_(session, 'settings.entity_write');
    return;
  }
  if (payload.action === 'getPayslips') {
    const session = requireSession_(payload.token);
    if (!payload.spreadsheetId) {
      if (session.user.legacyOwner) return;
      throw new Error(AUTH_PERMISSION_DENIED_);
    }
    const entity = getEntityRecordBySpreadsheetId_(payload.spreadsheetId);
    const membership = getEntityMembership_(session.user.userId, entity.id);
    if (membership && membership.permissions['payroll.read_all'] === true) {
      requirePermission(session, entity.id, 'payroll.read_all');
    } else {
      requirePermission(session, entity.id, 'payroll.read_self');
    }
    return;
  }

  const permissionKey = API_ACTION_PERMISSIONS_[payload.action];
  if (!permissionKey) return;
  const session = requireSession_(payload.token);
  if (!payload.spreadsheetId) {
    if (session.user.legacyOwner) return;
    throw new Error(AUTH_PERMISSION_DENIED_);
  }
  const entity = getEntityRecordBySpreadsheetId_(payload.spreadsheetId);
  requirePermission(session, entity.id, permissionKey);
}

const COMPANY_PROFILE_FIELDS_ = [
  'ragioneSociale',
  'indirizzo',
  'codiceAzienda',
  'posizioneInps',
  'patInail',
  'filiale',
  'unitaLocale',
  'centroDiCosto',
  'frontespizioIndirizzo',
  'payrollRounding',
  'partitaIva',
  'codiceFiscale',
  'email',
  'pec',
  'codiceDestinatario',
  'telefono',
  'regimeFiscale',
  'cap',
  'comune',
  'provincia',
  'nazione',
  'codiceRea',
  'codiceReaNumero',
  'statoUfficio',
  'capitaleSociale',
  'socioUnico',
  'liquidazione',
  'tipoSoggetto',
  'ateco',
  'coefficienteRedditivita',
  'aliquotaForfettario',
  'nuovaAttivita',
  'attivitaAteco',
  'gestionePrevidenziale',
  'aliquotaGestioneSeparata',
  'contributoFissoAnnuale',
  'redditoMinimaleInps',
  'aliquotaEccedenzaInps',
  'saldoAnnoPrecedente',
  'periodoIva',
  'addizionaleRegionale',
  'addizionaleComunale',
];
const COMPANY_PROFILE_ACCOUNT_FIELDS_ = [
  'clienti',
  'ricavi',
  'iva',
  'ritenute',
  'cassa',
  'gestione',
  'bollo',
  'incassi',
  'costi',
  'ivaCredito',
  'fornitori',
];

function getCompanyProfile_(token, spreadsheetId) {
  requireSession_(token);
  const spreadsheet = getSpreadsheetForCompanyProfile_(token, spreadsheetId);
  const sheet = spreadsheet.getSheetByName('Impostazioni');
  if (!sheet || sheet.getLastRow() < 2) return { profile: null };

  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues();
  const values = {};
  rows.forEach(row => {
    const key = String(row[0] || '');
    if (key) values[key] = String(row[1] || '');
  });
  if (!COMPANY_PROFILE_FIELDS_.some(key => Object.prototype.hasOwnProperty.call(values, key))) {
    return { profile: null };
  }

  const profile = { conti: {} };
  const numericProfileFields = [
    'coefficienteRedditivita',
    'aliquotaForfettario',
    'aliquotaGestioneSeparata',
    'contributoFissoAnnuale',
    'redditoMinimaleInps',
    'aliquotaEccedenzaInps',
    'saldoAnnoPrecedente',
    'addizionaleRegionale',
    'addizionaleComunale'
  ];
  const numericProfileDefaults = {
    coefficienteRedditivita: 78,
    aliquotaForfettario: 15,
    aliquotaGestioneSeparata: 26.07,
    contributoFissoAnnuale: 4400,
    redditoMinimaleInps: 18555,
    aliquotaEccedenzaInps: 24,
    saldoAnnoPrecedente: 0,
    addizionaleRegionale: 0,
    addizionaleComunale: 0
  };
  COMPANY_PROFILE_FIELDS_.forEach(key => {
    const value = values[key] || '';
    if (key === 'nuovaAttivita' || key === 'frontespizioIndirizzo') profile[key] = value === 'true';
    else if (key === 'payrollRounding') profile[key] = value || 'cent';
    else if (key === 'attivitaAteco') {
      try {
        profile[key] = value ? JSON.parse(value) : [];
      } catch (error) {
        throw new Error('La configurazione dei codici ATECO non è leggibile.');
      }
    }
    else if (numericProfileFields.includes(key)) profile[key] = value === '' ? numericProfileDefaults[key] : Number(value);
    else if (key === 'gestionePrevidenziale') profile[key] = value || 'nessuna';
    else profile[key] = value;
  });
  COMPANY_PROFILE_ACCOUNT_FIELDS_.forEach(key => {
    profile.conti[key] = values['conti.' + key] || '';
  });
  return { profile: profile };
}

function saveCompanyProfile_(token, source, spreadsheetId) {
  requireSession_(token);
  const profile = normalizeCompanyProfile_(source);
  const spreadsheet = getSpreadsheetForCompanyProfile_(token, spreadsheetId);
  let sheet = spreadsheet.getSheetByName('Impostazioni');
  if (!sheet) sheet = spreadsheet.insertSheet('Impostazioni');
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, 2).setValues([['Campo', 'Valore']]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  } else {
    const headers = sheet.getRange(1, 1, 1, 2).getValues()[0];
    if (headers[0] !== 'Campo' || headers[1] !== 'Valore') {
      throw new Error('La scheda Impostazioni del foglio contabile ha intestazioni non valide.');
    }
  }

  const rows = COMPANY_PROFILE_FIELDS_.map(key => [key, profile[key]]);
  COMPANY_PROFILE_ACCOUNT_FIELDS_.forEach(key => rows.push(['conti.' + key, profile.conti[key]]));
  const previousDataRows = Math.max(0, sheet.getLastRow() - 1);
  if (previousDataRows) sheet.getRange(2, 1, previousDataRows, 2).clearContent();
  const dataRange = sheet.getRange(2, 1, rows.length, 2);
  dataRange.setNumberFormat('@');
  dataRange.setValues(rows);
  return Object.assign({}, profile, {
    attivitaAteco: JSON.parse(profile.attivitaAteco || '[]'),
    nuovaAttivita: profile.nuovaAttivita === 'true'
  });
}

function getSpreadsheetForCompanyProfile_(token, spreadsheetId) {
  if (!spreadsheetId) throw new Error('Seleziona un’entità prima di aprire le impostazioni.');
  return getSpreadsheetForSession_(token, spreadsheetId);
}

function normalizeCompanyProfile_(source) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw new Error('Dati dell’emittente non validi.');
  }
  const profile = { conti: {} };
  const numericFields = {
    coefficienteRedditivita: true,
    aliquotaForfettario: true,
    aliquotaGestioneSeparata: true,
    contributoFissoAnnuale: true,
    redditoMinimaleInps: true,
    aliquotaEccedenzaInps: true,
    saldoAnnoPrecedente: true,
    addizionaleRegionale: true,
    addizionaleComunale: true
  };
  const numericDefaults = {
    coefficienteRedditivita: 78,
    aliquotaForfettario: 15,
    aliquotaGestioneSeparata: 26.07,
    contributoFissoAnnuale: 4400,
    redditoMinimaleInps: 18555,
    aliquotaEccedenzaInps: 24,
    saldoAnnoPrecedente: 0,
    addizionaleRegionale: 0,
    addizionaleComunale: 0
  };
  COMPANY_PROFILE_FIELDS_.forEach(key => {
    const value = source[key];
    if (key === 'nuovaAttivita' || key === 'frontespizioIndirizzo') {
      profile[key] = value === true ? 'true' : 'false';
      return;
    }
    if (key === 'payrollRounding') {
      profile[key] = value === undefined || value === '' ? 'cent' : value;
      return;
    }
    if (['codiceAzienda', 'posizioneInps', 'patInail', 'filiale', 'unitaLocale', 'centroDiCosto'].includes(key)
      && (value === undefined || value === null)) {
      profile[key] = '';
      return;
    }
    if (key === 'attivitaAteco') {
      if (!Array.isArray(value) || value.length > 10) {
        throw new Error('La lista dei codici ATECO non è valida.');
      }
      const activities = value.map(activity => {
        if (!activity || typeof activity.codice !== 'string' || activity.codice.trim().length > 10) {
          throw new Error('Un codice ATECO non è valido.');
        }
        const coefficient = Number(activity.coefficienteRedditivita);
        if (!activity.codice.trim() || !isFinite(coefficient) || coefficient < 0 || coefficient > 100) {
          throw new Error('Il codice ATECO e il coefficiente devono essere validi.');
        }
        return { codice: activity.codice.trim(), coefficienteRedditivita: coefficient };
      });
      if (new Set(activities.map(activity => activity.codice)).size !== activities.length) {
        throw new Error('Ogni codice ATECO può comparire una sola volta.');
      }
      profile[key] = JSON.stringify(activities);
      return;
    }
    if (numericFields[key]) {
      const number = value === undefined || value === '' ? numericDefaults[key] : Number(value);
      if (!isFinite(number)) throw new Error('Il campo "' + key + '" non è valido.');
      profile[key] = String(number);
      return;
    }
    if (typeof value !== 'string' || value.length > 200) {
      throw new Error('Il campo "' + key + '" non è valido.');
    }
    profile[key] = value;
  });
  if (!source.conti || typeof source.conti !== 'object' || Array.isArray(source.conti)) {
    throw new Error('Mappatura contabile non valida.');
  }
  COMPANY_PROFILE_ACCOUNT_FIELDS_.forEach(key => {
    const value = source.conti[key];
    if (typeof value !== 'string' || value.length > 200) {
      throw new Error('Il conto "' + key + '" non è valido.');
    }
    profile.conti[key] = value;
  });
  if (profile.gestionePrevidenziale && !['nessuna', 'gestione_separata', 'artigiani', 'commercianti'].includes(profile.gestionePrevidenziale)) {
    throw new Error('La gestione previdenziale selezionata non è valida.');
  }
  if (![5, 15].includes(Number(profile.aliquotaForfettario))) {
    throw new Error('L’aliquota forfettaria deve essere 5% oppure 15%.');
  }
  if (!['cent', 'euro'].includes(profile.payrollRounding)) {
    throw new Error('L’arrotondamento netto selezionato non è valido.');
  }
  [
    'coefficienteRedditivita',
    'aliquotaGestioneSeparata',
    'aliquotaEccedenzaInps'
  ].forEach(key => {
    const value = Number(profile[key]);
    if (value < 0 || value > 100) throw new Error('Il campo "' + key + '" deve essere tra 0 e 100.');
  });
  ['contributoFissoAnnuale', 'redditoMinimaleInps', 'saldoAnnoPrecedente'].forEach(key => {
    if (Number(profile[key]) < 0) throw new Error('Il campo "' + key + '" non può essere negativo.');
  });
  return profile;
}

function getChartOfAccounts_(token, spreadsheetId) {
  requireSession_(token);
  if (!spreadsheetId) throw new Error('Seleziona un’entità aziendale per leggere il Piano dei Conti.');
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  if (!spreadsheet) throw new Error('Il foglio dell’entità selezionata non è disponibile.');
  const sheet = spreadsheet.getSheetByName('Piano_Conti');
  if (!sheet || sheet.getLastRow() < 2) return [];
  const rows = sheet.getDataRange().getValues();
  const headers = rows[0].map(value => String(value || '').trim().toLowerCase());
  const column = name => headers.indexOf(name.toLowerCase());
  const codiceIndex = column('Codice');
  const descriptionIndex = column('Descrizione');
  const typeIndex = column('Tipo');
  const managementIndex = column('Gestione');
  const activeIndex = column('Attivo');
  if ([codiceIndex, descriptionIndex, typeIndex].some(index => index < 0)) {
    throw new Error('Le intestazioni del Piano dei Conti non sono valide.');
  }
  return rows.slice(1).map(row => {
    const activeValue = activeIndex < 0 ? true : row[activeIndex];
    const isActive = activeValue !== false && activeValue !== 0
      && !['false', 'no', '0'].includes(String(activeValue).trim().toLowerCase());
    return {
      codice: String(row[codiceIndex] || '').trim(),
      descrizione: String(row[descriptionIndex] || '').trim(),
      tipo: String(row[typeIndex] || '').trim(),
      gestione: managementIndex >= 0 ? String(row[managementIndex] || '').trim() : '',
      attivo: isActive,
    };
  }).filter(account => account.codice && account.descrizione && account.attivo);
}

function getTransactions_(token, anno, entity, spreadsheetId) {
  requireSession_(token);
  const year = String(anno || '');
  if (!/^\d{4}$/.test(year)) {
    throw new Error('Anno non valido.');
  }
  const sheetName = spreadsheetId ? year : ledgerSheetName_(year, entity);
  const spreadsheet = getMovementSpreadsheetForSession_(token, spreadsheetId);
  const sheet = spreadsheet && spreadsheet.getSheetByName(sheetName);
  if (!sheet) {
    if (spreadsheetId || entity === 'business') return [];
    throw new Error('Non esiste un foglio contabile per l\'anno ' + year + '.');
  }
  const lastRow = sheet.getLastRow();
  const width = Math.max(7, sheet.getLastColumn());
  const rows = lastRow ? sheet.getRange(1, 1, lastRow, width).getValues() : [];
  return parseTransactions_(rows);
}

function getTransactionHistory_(token, anno, entity, spreadsheetId) {
  requireSession_(token);
  const throughYear = String(anno || '');
  if (!/^\d{4}$/.test(throughYear)) {
    throw new Error('Anno non valido.');
  }
  const normalizedEntity = entity || 'private';
  ledgerSheetName_(throughYear, normalizedEntity);
  const spreadsheet = getMovementSpreadsheetForSession_(token, spreadsheetId);
  if (!spreadsheet) {
    throw new Error('Il progetto Apps Script deve essere collegato al foglio contabile.');
  }

  let years;
  let transactions;
  if (spreadsheetId) {
    const sheets = spreadsheet.getSheets()
      .map(sheet => ({ sheet: sheet, match: sheet.getName().match(/^(\d{4})$/) }))
      .filter(item => item.match && Number(item.match[1]) <= Number(throughYear))
      .sort((left, right) => Number(left.match[1]) - Number(right.match[1]));
    transactions = sheets.flatMap(item => {
      const lastRow = item.sheet.getLastRow();
      const width = Math.max(7, item.sheet.getLastColumn());
      return lastRow ? parseTransactions_(item.sheet.getRange(1, 1, lastRow, width).getValues()) : [];
    });
    years = sheets.map(item => Number(item.match[1]));
  } else {
    const yearPattern = normalizedEntity === 'business' ? /^AZIENDA_(\d{4})$/ : /^(\d{4})$/;
    const sheets = spreadsheet.getSheets()
      .map(sheet => ({ sheet: sheet, match: sheet.getName().match(yearPattern) }))
      .filter(item => item.match && Number(item.match[1]) <= Number(throughYear))
      .sort((left, right) => Number(left.match[1]) - Number(right.match[1]));
    transactions = sheets.flatMap(item => {
      const lastRow = item.sheet.getLastRow();
      const width = Math.max(7, item.sheet.getLastColumn());
      return lastRow ? parseTransactions_(item.sheet.getRange(1, 1, lastRow, width).getValues()) : [];
    });
    years = sheets.map(item => Number(item.match[1]));
  }

  return {
    years: years,
    transactions: transactions
  };
}

function appendTransaction_(token, transaction, entity, spreadsheetId, administrativeUnlock) {
  const session = requireSession_(token);
  const prepared = prepareLedgerTransaction_(transaction);
  const year = prepared.data.slice(0, 4);
  const sheetName = spreadsheetId ? year : ledgerSheetName_(year, entity);
  const spreadsheet = getMovementSpreadsheetForSession_(token, spreadsheetId);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    let sheet = spreadsheet && spreadsheet.getSheetByName(sheetName);
    if (sheet && sheet.getLastRow() > 0) {
      const existingIds = sheet.getRange(1, 2, sheet.getLastRow(), 1).getValues().flat();
      if (existingIds.includes(prepared.id)) {
        return { id: prepared.id, duplicate: true };
      }
    }
    assertAccountingPeriodUnlocked_(token, prepared.data, spreadsheetId, administrativeUnlock);
    if (!sheet && spreadsheetId && spreadsheet) {
      sheet = createLedgerYearSheet_(spreadsheet, sheetName);
    }
    if (!sheet && entity === 'business' && spreadsheet) {
      sheet = createLedgerYearSheet_(spreadsheet, sheetName);
    }
    if (!sheet) throw new Error('Non esiste un foglio contabile per l\'anno ' + year + '.');
    ensureMovementHeaders_(sheet);
    const storedRows = prepared.rows.map(row => row.concat([
      prepared.documentType, prepared.documentId
    ]));
    writeMovementRows_(sheet, storedRows);
    appendAccountingAuditLog_(spreadsheet, session, 'create',
      prepared.id, `Creata registrazione di Prima Nota del ${prepared.data}.`, {
        data: prepared.data,
        movimenti: prepared.rows.length
      });
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  return { id: prepared.id, duplicate: false };
}

function updateTransaction_(token, transaction, entity, spreadsheetId, administrativeUnlock) {
  const session = requireSession_(token);
  const prepared = prepareLedgerTransaction_(transaction);
  const spreadsheet = getMovementSpreadsheetForSession_(token, spreadsheetId);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sourceRows = findLedgerRowsById_(spreadsheet, prepared.id, entity, spreadsheetId);
    if (!sourceRows.length) throw new Error('La registrazione da aggiornare non è stata trovata.');
    const sourceYears = [...new Set(sourceRows.map(item => item.year))];
    if (sourceYears.length !== 1) {
      throw new Error('L’identificativo della registrazione è presente in più esercizi.');
    }
    const originalDate = normalizeLedgerDate_(sourceRows[0].date);
    if (!originalDate || sourceRows.some(item => normalizeLedgerDate_(item.date) !== originalDate)) {
      throw new Error('Le righe della registrazione esistente hanno date incoerenti.');
    }
    assertAccountingPeriodUnlocked_(token, originalDate, spreadsheetId, administrativeUnlock);
    assertAccountingPeriodUnlocked_(token, prepared.data, spreadsheetId, administrativeUnlock);

    const year = prepared.data.slice(0, 4);
    const targetName = spreadsheetId ? year : ledgerSheetName_(year, entity);
    let targetSheet = spreadsheet.getSheetByName(targetName);
    if (!targetSheet) targetSheet = createLedgerYearSheet_(spreadsheet, targetName);
    ensureMovementHeaders_(targetSheet);
    const storedRows = prepared.rows.map(row => row.concat([
      prepared.documentType, prepared.documentId
    ]));
    writeMovementRows_(targetSheet, storedRows);

    sourceRows.sort((left, right) => right.row - left.row).forEach(item => {
      item.sheet.deleteRow(item.row);
    });
    appendAccountingAuditLog_(spreadsheet, session, 'update', prepared.id,
      `Aggiornata registrazione di Prima Nota ${prepared.id}.`, {
        dataPrecedente: originalDate,
        dataNuova: prepared.data,
        movimenti: prepared.rows.length
      });
    SpreadsheetApp.flush();
    return { id: prepared.id, updated: true };
  } finally {
    lock.releaseLock();
  }
}

function deleteTransaction_(token, transactionId, entity, spreadsheetId, administrativeUnlock) {
  const session = requireSession_(token);
  const id = String(transactionId || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw new Error('Identificativo della registrazione non valido.');
  }
  const spreadsheet = getMovementSpreadsheetForSession_(token, spreadsheetId);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sourceRows = findLedgerRowsById_(spreadsheet, id, entity, spreadsheetId);
    if (!sourceRows.length) throw new Error('La registrazione da eliminare non è stata trovata.');
    const sourceYears = [...new Set(sourceRows.map(item => item.year))];
    if (sourceYears.length !== 1) {
      throw new Error('L’identificativo della registrazione è presente in più esercizi.');
    }
    const originalDate = normalizeLedgerDate_(sourceRows[0].date);
    if (!originalDate || sourceRows.some(item => normalizeLedgerDate_(item.date) !== originalDate)) {
      throw new Error('Le righe della registrazione esistente hanno date incoerenti.');
    }
    assertAccountingPeriodUnlocked_(token, originalDate, spreadsheetId, administrativeUnlock);
    sourceRows.sort((left, right) => right.row - left.row).forEach(item => {
      item.sheet.deleteRow(item.row);
    });
    appendAccountingAuditLog_(spreadsheet, session, 'delete', id,
      `Eliminata registrazione di Prima Nota ${id}.`, { data: originalDate });
    SpreadsheetApp.flush();
    return { id: id, deleted: true };
  } finally {
    lock.releaseLock();
  }
}

function prepareLedgerTransaction_(transaction) {
  const date = String(transaction && transaction.data || '');
  const id = String(transaction && transaction.id || '');
  const movements = transaction && transaction.movimenti;
  const parsedDate = new Date(date + 'T00:00:00.000Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)
    || isNaN(parsedDate.getTime())
    || parsedDate.toISOString().slice(0, 10) !== date) {
    throw new Error('Data della registrazione non valida.');
  }
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw new Error('Identificativo della registrazione non valido.');
  }
  if (!Array.isArray(movements) || movements.length < 2 || movements.length > 100) {
    throw new Error('La registrazione deve contenere da 2 a 100 righe.');
  }

  let totalDebit = 0;
  let totalCredit = 0;
  const rows = movements.map(movement => {
    const account = sanitizeString_(movement.conto);
    const description = sanitizeString_(movement.descrizione);
    const management = sanitizeString_(movement.gestione);
    const debit = Number(movement.dare);
    const credit = Number(movement.avere);
    if (!account || !isFinite(debit) || !isFinite(credit) || debit < 0 || credit < 0) {
      throw new Error('Conto o importo non valido.');
    }
    const debitCents = Math.round(debit * 100);
    const creditCents = Math.round(credit * 100);
    if ((debitCents > 0) === (creditCents > 0)) {
      throw new Error('Ogni riga deve avere un importo solo in Dare oppure in Avere.');
    }
    totalDebit += debitCents;
    totalCredit += creditCents;
    return [date, id, account, description, management, debitCents / 100, creditCents / 100];
  });
  if (totalDebit <= 0 || totalDebit !== totalCredit) {
    throw new Error('La registrazione non è bilanciata.');
  }

  const documentType = sanitizeString_(transaction && transaction.relatedDocumentType);
  const documentId = sanitizeString_(transaction && transaction.relatedDocumentId);
  if (documentType && !['invoice', 'expense', 'credit-note'].includes(documentType)) {
    throw new Error('Tipo documento collegato non valido.');
  }
  if (Boolean(documentType) !== Boolean(documentId)) {
    throw new Error('Riferimento al documento collegato incompleto.');
  }
  if (documentId && !/^[0-9a-f-]{36}$/i.test(documentId)) {
    throw new Error('Identificativo del documento collegato non valido.');
  }
  return {
    data: date,
    id: id,
    rows: rows,
    documentType: documentType,
    documentId: documentId
  };
}

function findLedgerRowsById_(spreadsheet, transactionId, entity, spreadsheetId) {
  const yearPattern = spreadsheetId
    ? /^(\d{4})$/
    : entity === 'business' ? /^AZIENDA_(\d{4})$/ : /^(\d{4})$/;
  return spreadsheet.getSheets().flatMap(sheet => {
    const match = sheet.getName().match(yearPattern);
    if (!match || sheet.getLastRow() < 2) return [];
    const ids = sheet.getRange(2, 2, sheet.getLastRow() - 1, 1).getValues().flat();
    return ids.flatMap((id, index) => String(id) === transactionId
      ? [{
        sheet: sheet,
        row: index + 2,
        year: match[1],
        date: sheet.getRange(index + 2, 1).getValue()
      }]
      : []);
  });
}

function createLedgerYearSheet_(spreadsheet, sheetName) {
  const sheet = spreadsheet.insertSheet(sheetName);
  sheet.getRange(1, 1, 1, ENTITY_MOVEMENT_HEADERS_.length)
    .setValues([ENTITY_MOVEMENT_HEADERS_])
    .setFontWeight('bold');
  sheet.setFrozenRows(1);
  return sheet;
}

function ledgerSheetName_(year, entity) {
  const normalizedEntity = entity || 'private';
  if (normalizedEntity !== 'private' && normalizedEntity !== 'business') {
    throw new Error('Entità contabile non valida.');
  }
  return normalizedEntity === 'business' ? 'AZIENDA_' + year : year;
}

function getInvoices_(token, anno, spreadsheetId) {
  requireSession_(token);
  const year = String(anno || '');
  const allYears = year === 'all';
  if (!allYears && !/^\d{4}$/.test(year)) throw new Error('Anno non valido.');
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  const sheet = spreadsheet && spreadsheet.getSheetByName('Fatture');
  if (!sheet || sheet.getLastRow() < 2) return [];

  return sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).getValues()
    .filter(row => row[6] === 'emessa')
    .map(row => JSON.parse(row[7]))
    .filter(invoice => allYears
      || String(invoice.data || '').slice(0, 4) === year
      || (Array.isArray(invoice.payments) && invoice.payments.some(payment => String(payment.data || '').slice(0, 4) === year))
      || hasReverseChargeDeadlineInYear_(invoice, year))
    .sort((left, right) => right.numero.localeCompare(left.numero));
}

function hasReverseChargeDeadlineInYear_(invoice, year) {
  const documentType = String(invoice.documentType || invoice.tipoDocumento || '');
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(String(invoice.data || ''));
  if (!match || !['TD16', 'TD17', 'TD18', 'TD19'].includes(documentType)) return false;
  const issueYear = Number(match[1]);
  const issueMonth = Number(match[2]);
  if (issueMonth < 1 || issueMonth > 12) return false;
  return issueYear + (issueMonth === 12 ? 1 : 0) === Number(year);
}

function registerDocumentPayment_(token, documentType, documentId, sourcePayment, spreadsheetId, administrativeUnlock) {
  const session = requireSession_(token);
  if (!['invoice', 'expense'].includes(String(documentType || ''))) {
    throw new Error('Tipo documento non valido per la registrazione del pagamento.');
  }
  const id = String(documentId || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('Identificativo documento non valido.');
  const source = sourcePayment || {};
  const date = String(source.data || '');
  const parsedDate = new Date(date + 'T00:00:00.000Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)
    || isNaN(parsedDate.getTime())
    || parsedDate.toISOString().slice(0, 10) !== date) {
    throw new Error('Data del pagamento non valida.');
  }
  const amountCents = Math.round(Number(source.importo) * 100);
  const account = sanitizeString_(source.conto);
  const transactionId = String(source.linkedTransactionId || '');
  if (!isFinite(amountCents) || amountCents <= 0 || !account
    || !/^[0-9a-f-]{36}$/i.test(transactionId)) {
    throw new Error('Importo, conto o identificativo del pagamento non valido.');
  }

  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  const movementsSpreadsheet = getMovementSpreadsheetForSession_(token, spreadsheetId);
  if (!spreadsheet || !movementsSpreadsheet) {
    throw new Error('Il progetto Apps Script non è collegato al foglio contabile.');
  }
  const sheetName = documentType === 'invoice' ? 'Fatture' : 'Spese';
  const sheet = spreadsheet.getSheetByName(sheetName);
  const rowIndex = sheet ? findBusinessDocumentRow_(sheet, id) : 0;
  if (!rowIndex) throw new Error('Documento non trovato o non ancora registrato.');

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const document = JSON.parse(sheet.getRange(rowIndex, 8).getValue());
    const payments = Array.isArray(document.payments) ? document.payments : [];
    const existing = payments.find(payment => payment.linkedTransactionId === transactionId);
    if (existing) {
      return { payment: existing, duplicate: true, remaining: getDocumentPaymentRemainingCents_(documentType, document, payments) / 100 };
    }
    assertAccountingPeriodUnlocked_(token, date, spreadsheetId, administrativeUnlock);

    const isInvoice = documentType === 'invoice';
    const invoiceType = String(document.documentType || document.tipoDocumento || 'TD01');
    if (isInvoice && (invoiceType === 'TD04' || ['TD16', 'TD17', 'TD18', 'TD19'].includes(invoiceType))) {
      throw new Error('Il documento selezionato non è un credito v/clienti da incassare.');
    }
    if (!isInvoice && (document.tipoDocumento || 'TD01') === 'TD04') {
      throw new Error('Una nota di credito fornitore non può essere registrata come pagamento.');
    }

    const totalCents = isInvoice
      ? Math.round(Number(document.totali && document.totali.totale) * 100)
      : Math.round(Number(document.totale) * 100);
    const paidCents = isInvoice && document.pagamento && document.pagamento.incassata && payments.length === 0
      ? totalCents
      : payments.reduce((sum, payment) => sum + Math.max(0, Math.round(Number(payment.importo) * 100)), 0);
    const remainingCents = Math.max(0, totalCents - paidCents);
    if (!isFinite(totalCents) || totalCents <= 0 || amountCents > remainingCents) {
      throw new Error('L’importo supera il residuo ancora da saldare.');
    }

    const payment = {
      data: date,
      importo: amountCents / 100,
      conto: account,
      linkedTransactionId: transactionId
    };
    const counterparty = isInvoice
      ? sanitizeString_(document.cliente && document.cliente.ragioneSociale)
      : sanitizeString_(document.fornitore && document.fornitore.ragioneSociale);
    const documentNumber = sanitizeString_(document.numero || document.numeroDocumento);
    const description = ((isInvoice ? 'Incasso fattura ' : 'Pagamento fornitore ')
      + documentNumber + ' - ' + counterparty).slice(0, 200);
    const counterpartyAccount = isInvoice
      ? sanitizeString_(document.conti && document.conti.clienti)
      : sanitizeString_(document.conti && document.conti.fornitori);
    if (!counterpartyAccount) throw new Error('Conto clienti o fornitori non configurato nel documento.');
    const movements = isInvoice
      ? [
          { conto: account, dare: payment.importo, avere: 0 },
          { conto: counterpartyAccount, dare: 0, avere: payment.importo }
        ]
      : [
          { conto: counterpartyAccount, dare: payment.importo, avere: 0 },
          { conto: account, dare: 0, avere: payment.importo }
        ];
    const ledger = getEntityLedgerSheet_(movementsSpreadsheet, date.slice(0, 4), spreadsheetId);
    ensureMovementHeaders_(ledger);
    if (!ledgerHasTransaction_(ledger, transactionId)) {
      const rows = movements.map(movement => [
        date, transactionId, movement.conto, description, '', movement.dare, movement.avere,
        documentType, id
      ]);
      writeMovementRows_(ledger, rows);
    }

    document.payments = payments.concat([payment]);
    if (isInvoice) {
      document.pagamento = Object.assign({}, document.pagamento || {}, {
        incassata: paidCents + amountCents >= totalCents
      });
    }
    sheet.getRange(rowIndex, 8).setValue(JSON.stringify(document));
    appendAccountingAuditLog_(spreadsheet, session, 'create', transactionId,
      `${isInvoice ? 'Registrato incasso' : 'Registrato pagamento'} ${documentNumber} del ${date}.`, {
        documentType: documentType,
        documentId: id,
        importo: payment.importo
      });
    SpreadsheetApp.flush();
    return {
      payment: payment,
      duplicate: false,
      remaining: Math.max(0, totalCents - paidCents - amountCents) / 100
    };
  } finally {
    lock.releaseLock();
  }
}

function findBusinessDocumentRow_(sheet, id) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;
  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues().flat();
  const index = ids.indexOf(id);
  return index < 0 ? 0 : index + 2;
}

function getDocumentPaymentRemainingCents_(documentType, document, payments) {
  const totalCents = documentType === 'invoice'
    ? Math.round(Number(document.totali && document.totali.totale) * 100)
    : Math.round(Number(document.totale) * 100);
  const paidCents = documentType === 'invoice' && document.pagamento
    && document.pagamento.incassata && payments.length === 0
    ? totalCents
    : payments.reduce((sum, payment) => sum + Math.max(0, Math.round(Number(payment.importo) * 100)), 0);
  return Math.max(0, totalCents - paidCents);
}

function getCustomers_(token, spreadsheetId) {
  requireSession_(token);
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  if (!spreadsheet) throw new Error('Il progetto Apps Script non è collegato al foglio contabile.');
  const sheet = getOrCreateSheet_(spreadsheet, 'Clienti', ['ID', 'Dettaglio JSON']);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues()
    .map(row => JSON.parse(row[1]))
    .sort((left, right) => left.ragioneSociale.localeCompare(right.ragioneSociale, 'it'));
}

function saveCustomer_(token, source, spreadsheetId) {
  requireSession_(token);
  const customer = normalizeCustomer_(source);
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  if (!spreadsheet) throw new Error('Il progetto Apps Script non è collegato al foglio contabile.');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getOrCreateSheet_(spreadsheet, 'Clienti', ['ID', 'Dettaglio JSON']);
    const lastRow = sheet.getLastRow();
    const ids = lastRow < 2 ? [] : sheet.getRange(2, 1, lastRow - 1, 1).getValues().flat();
    const existingIndex = ids.indexOf(customer.id);
    const rowIndex = existingIndex < 0 ? sheet.getLastRow() + 1 : existingIndex + 2;
    sheet.getRange(rowIndex, 1, 1, 2).setValues([[customer.id, JSON.stringify(customer)]]);
    SpreadsheetApp.flush();
    return customer;
  } finally {
    lock.releaseLock();
  }
}

function normalizeCustomer_(source) {
  const customer = source || {};
  const id = String(customer.id || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('Identificativo cliente non valido.');
  const defaultDiscount = customer.defaultDiscount === undefined || customer.defaultDiscount === null
    ? undefined
    : normalizeClientDiscount_(customer.defaultDiscount);
  const serviceRates = customer.serviceRates === undefined ? undefined : normalizeClientServiceRates_(customer.serviceRates);
  const normalized = {
    id: id,
    ragioneSociale: sanitizeString_(customer.ragioneSociale),
    indirizzo: sanitizeString_(customer.indirizzo),
    partitaIva: sanitizeString_(customer.partitaIva),
    codiceFiscale: sanitizeString_(customer.codiceFiscale),
    email: sanitizeString_(customer.email),
    nazione: sanitizeString_(customer.nazione) || 'Italia',
    provincia: sanitizeString_(customer.provincia),
    codiceDestinatario: sanitizeString_(customer.codiceDestinatario),
    pec: sanitizeString_(customer.pec),
    tipologia: sanitizeString_(customer.tipologia),
    cap: sanitizeString_(customer.cap),
    comune: sanitizeString_(customer.comune),
    telefono: sanitizeString_(customer.telefono),
    defaultDiscount: defaultDiscount,
    serviceRates: serviceRates,
    crmNotes: sanitizeString_(customer.crmNotes)
  };
  if (!normalized.ragioneSociale || (!normalized.partitaIva && !normalized.codiceFiscale)) {
    throw new Error('Ragione sociale e partita IVA o codice fiscale sono obbligatori.');
  }
  if (normalized.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized.email)) {
    throw new Error('Email cliente non valida.');
  }
  return normalized;
}

function normalizeClientDiscount_(source) {
  const discount = source || {};
  const type = String(discount.type || '');
  if (type === 'percent') {
    const value = Number(discount.value);
    if (!isFinite(value) || value < 0 || value > 100) {
      throw new Error('Lo sconto percentuale cliente deve essere compreso tra 0 e 100.');
    }
    return { type: 'percent', value: value };
  }
  if (type === 'fixed') {
    const amountPerUnit = Number(discount.amountPerUnit);
    if (!isFinite(amountPerUnit) || amountPerUnit < 0) {
      throw new Error('Lo sconto fisso per unità cliente deve essere un importo non negativo.');
    }
    return { type: 'fixed', amountPerUnit: Math.round(amountPerUnit * 100) / 100 };
  }
  throw new Error('Tipo di sconto cliente non valido.');
}

function normalizeClientServiceRates_(source) {
  if (!Array.isArray(source) || source.length > 100) {
    throw new Error('Il listino cliente deve contenere al massimo 100 tariffe.');
  }
  const seenServiceIds = new Set();
  return source.map(rate => {
    const serviceId = sanitizeString_(rate && rate.serviceId);
    if (!serviceId || seenServiceIds.has(serviceId)) {
      throw new Error('Gli identificativi dei servizi nel listino cliente devono essere univoci.');
    }
    seenServiceIds.add(serviceId);
    const normalized = { serviceId: serviceId };
    ['unitPrice', 'hourlyRate'].forEach(key => {
      if (rate[key] === undefined || rate[key] === null || rate[key] === '') return;
      const amount = Number(rate[key]);
      if (!isFinite(amount) || amount < 0) throw new Error('Le tariffe del cliente devono essere importi non negativi.');
      normalized[key] = Math.round(amount * 100) / 100;
    });
    if (normalized.unitPrice === undefined && normalized.hourlyRate === undefined) {
      throw new Error('Ogni tariffa cliente deve indicare un prezzo unitario o orario.');
    }
    return normalized;
  });
}

function getCreditNotes_(token, anno, spreadsheetId) {
  requireSession_(token);
  const year = String(anno || '');
  if (!/^\d{4}$/.test(year)) throw new Error('Anno non valido.');
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  const sheet = spreadsheet && spreadsheet.getSheetByName('NoteCredito');
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).getValues()
    .filter(row => String(row[1]) === year && row[6] === 'emessa')
    .map(row => JSON.parse(row[7]))
    .sort((left, right) => right.numero.localeCompare(left.numero));
}

function issueCreditNote_(token, source, spreadsheetId) {
  requireSession_(token);
  const note = source || {};
  const id = String(note.id || '');
  const data = String(note.data || '');
  const fatturaId = String(note.fatturaId || '');
  const amount = Number(note.importo);
  const parsedDate = new Date(data + 'T00:00:00.000Z');
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f-]{36}$/i.test(fatturaId)) {
    throw new Error('Identificativo della nota di credito o della fattura non valido.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== data) {
    throw new Error('Data della nota di credito non valida.');
  }
  if (!isFinite(amount) || amount <= 0) throw new Error('Importo della nota di credito non valido.');
  const amountCents = Math.round(amount * 100);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
    const movementsSpreadsheet = getMovementSpreadsheetForSession_(token, spreadsheetId);
    if (!spreadsheet) throw new Error('Il progetto Apps Script non è collegato al foglio contabile.');
    const invoiceSheet = spreadsheet.getSheetByName('Fatture');
    const invoiceRow = invoiceSheet && findInvoiceRow_(invoiceSheet, fatturaId);
    if (!invoiceRow) throw new Error('La fattura originaria non è stata trovata.');
    const invoice = JSON.parse(invoiceSheet.getRange(invoiceRow, 8).getValue());
    if (invoice.stato !== 'emessa') throw new Error('La fattura originaria non è emessa.');

    const notesSheet = getOrCreateSheet_(spreadsheet, 'NoteCredito', [
      'ID', 'Anno', 'Numero', 'Fattura origine', 'Data', 'Importo', 'Stato', 'Dettaglio JSON'
    ]);
    const rows = notesSheet.getLastRow() < 2
      ? []
      : notesSheet.getRange(2, 1, notesSheet.getLastRow() - 1, 8).getValues();
    const duplicateIndex = rows.findIndex(row => row[0] === id);
    let issued;
    let rowIndex;
    if (duplicateIndex >= 0) {
      issued = JSON.parse(rows[duplicateIndex][7]);
      rowIndex = duplicateIndex + 2;
      const existingLedger = movementsSpreadsheet.getSheetByName(
        spreadsheetId ? issued.data.slice(0, 4) : ledgerSheetName_(issued.data.slice(0, 4), 'business')
      );
      if (issued.stato === 'emessa' && existingLedger && ledgerHasTransaction_(existingLedger, id)) return issued;
    }
    const creditedCents = rows.reduce((sum, row) => {
      if (row[6] !== 'emessa') return sum;
      const saved = JSON.parse(row[7]);
      return saved.fatturaId === fatturaId ? sum + Math.round(Number(saved.importo) * 100) : sum;
    }, 0);
    const invoiceCents = Math.round(Number(invoice.totali.totale) * 100);
    if (!issued && amountCents > invoiceCents - creditedCents) throw new Error('L’importo supera il residuo ancora stornabile della fattura.');

    const year = issued ? issued.data.slice(0, 4) : data.slice(0, 4);
    if (!issued) {
      const number = year + '/NC/' + String(nextCreditNoteNumber_(notesSheet, year)).padStart(4, '0');
      issued = {
        id: id,
        data: data,
        fatturaId: fatturaId,
        fatturaNumero: invoice.numero,
        cliente: invoice.cliente,
        importo: amountCents / 100,
        note: sanitizeString_(note.note),
        numero: number,
        stato: 'in elaborazione'
      };
      rowIndex = notesSheet.getLastRow() + 1;
      notesSheet.getRange(rowIndex, 1, 1, 8).setValues([[
        id, year, number, fatturaId, data, amountCents / 100, issued.stato, JSON.stringify(issued)
      ]]);
    }
    const number = issued.numero;
    const creditRows = creditNoteJournalMovements_(invoice, amountCents).map(movement => [
      issued.data, id, movement.conto, ('Nota di credito ' + number + ' - ' + invoice.cliente.ragioneSociale).slice(0, 200),
      movement.gestione, movement.dare, movement.avere, 'credit-note', issued.id
    ]);
    const ledger = getEntityLedgerSheet_(movementsSpreadsheet, year, spreadsheetId);
    ensureMovementHeaders_(ledger);
    if (!ledgerHasTransaction_(ledger, id)) {
      writeMovementRows_(ledger, creditRows);
    }
    issued.stato = 'emessa';
    notesSheet.getRange(rowIndex, 7, 1, 2).setValues([['emessa', JSON.stringify(issued)]]);
    SpreadsheetApp.flush();
    return issued;
  } finally {
    lock.releaseLock();
  }
}

function nextCreditNoteNumber_(sheet, year) {
  const lastRow = sheet.getLastRow();
  const numbers = lastRow < 2 ? [] : sheet.getRange(2, 3, lastRow - 1, 1).getValues().flat();
  return numbers.reduce((highest, value) => {
    const match = String(value).match(new RegExp('^' + year + '/NC/(\\d+)$'));
    return match ? Math.max(highest, Number(match[1])) : highest;
  }, 0) + 1;
}

function creditNoteJournalMovements_(invoice, amountCents) {
  const original = invoiceJournalMovements_(invoice);
  const originalTotalCents = Math.round(Number(invoice.totali.totale) * 100);
  const factor = amountCents / originalTotalCents;
  const reversed = original.map(movement => ({
    conto: movement.conto,
    gestione: movement.gestione,
    dare: movement.avere > 0 ? Math.round(movement.avere * 100 * factor) / 100 : 0,
    avere: movement.dare > 0
      ? movement.conto === invoice.conti.clienti
        ? amountCents / 100
        : Math.round(movement.dare * 100 * factor) / 100
      : 0
  }));
  const debitCents = reversed.reduce((sum, movement) => sum + Math.round(movement.dare * 100), 0);
  const creditCents = reversed.reduce((sum, movement) => sum + Math.round(movement.avere * 100), 0);
  const revenue = reversed
    .filter(movement => movement.dare > 0 && movement.gestione === invoice.conti.gestione)
    .sort((left, right) => right.dare - left.dare)[0];
  if (!revenue) throw new Error('La fattura non contiene un conto ricavi stornabile.');
  revenue.dare = Math.round((revenue.dare * 100 + creditCents - debitCents)) / 100;
  if (revenue.dare <= 0) throw new Error('L’importo è troppo piccolo per generare una nota di credito bilanciata.');
  return reversed.filter(movement => movement.dare > 0 || movement.avere > 0);
}

function getSuppliers_(token, spreadsheetId) {
  requireSession_(token);
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  const sheet = spreadsheet && spreadsheet.getSheetByName('Fornitori');
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues()
    .map(row => JSON.parse(row[1]))
    .sort((left, right) => left.ragioneSociale.localeCompare(right.ragioneSociale, 'it'));
}

function saveSupplier_(token, source, spreadsheetId) {
  requireSession_(token);
  return saveBusinessCounterparty_(token, source, 'Fornitori', spreadsheetId);
}

function saveBusinessCounterparty_(token, source, sheetName, spreadsheetId) {
  const customer = normalizeCustomer_(source);
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  if (!spreadsheet) throw new Error('Il progetto Apps Script non è collegato al foglio contabile.');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    saveBusinessCounterpartyRow_(spreadsheet, sheetName, customer);
    SpreadsheetApp.flush();
    return customer;
  } finally {
    lock.releaseLock();
  }
}

function saveBusinessCounterpartyRow_(spreadsheet, sheetName, customer) {
  const sheet = getOrCreateSheet_(spreadsheet, sheetName, ['ID', 'Dettaglio JSON']);
  const lastRow = sheet.getLastRow();
  const ids = lastRow < 2 ? [] : sheet.getRange(2, 1, lastRow - 1, 1).getValues().flat();
  const existingIndex = ids.indexOf(customer.id);
  const rowIndex = existingIndex < 0 ? sheet.getLastRow() + 1 : existingIndex + 2;
  sheet.getRange(rowIndex, 1, 1, 2).setValues([[customer.id, JSON.stringify(customer)]]);
}

function getExpenses_(token, anno, spreadsheetId) {
  requireSession_(token);
  const year = String(anno || '');
  const allYears = year === 'all';
  if (!allYears && !/^\d{4}$/.test(year)) throw new Error('Anno non valido.');
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  const sheet = spreadsheet && spreadsheet.getSheetByName('Spese');
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).getValues()
    .filter(row => row[6] === 'registrata')
    .map(row => JSON.parse(row[7]))
    .filter(expense => allYears
      || String(expense.data || '').slice(0, 4) === year
      || (Array.isArray(expense.payments) && expense.payments.some(payment => String(payment.data || '').slice(0, 4) === year)))
    .sort((left, right) => right.data.localeCompare(left.data));
}

function issueExpense_(token, source, spreadsheetId) {
  requireSession_(token);
  const expense = source || {};
  const id = String(expense.id || '');
  const data = String(expense.data || '');
  const date = new Date(data + 'T00:00:00.000Z');
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('Identificativo spesa non valido.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== data) throw new Error('Data spesa non valida.');
  const dataScadenza = String(expense.dataScadenza || '');
  if (dataScadenza) {
    const dueDate = new Date(dataScadenza + 'T00:00:00.000Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dataScadenza)
      || isNaN(dueDate.getTime())
      || dueDate.toISOString().slice(0, 10) !== dataScadenza) {
      throw new Error('Data di scadenza spesa non valida.');
    }
  }
  const tipoDocumento = sanitizeString_(expense.tipoDocumento || expense.documentType) || 'TD01';
  if (!/^TD\d{2}$/.test(tipoDocumento)) throw new Error('Tipo documento FatturaPA non valido.');
  const linkedAutofatturaType = sanitizeString_(expense.linkedAutofatturaType);
  const linkedAutofatturaId = sanitizeString_(expense.linkedAutofatturaId);
  if (linkedAutofatturaType && !['TD17', 'TD18'].includes(linkedAutofatturaType)) {
    throw new Error('Tipo di autofattura collegata non valido.');
  }
  if (linkedAutofatturaType && !/^[0-9a-f-]{36}$/i.test(linkedAutofatturaId)) {
    throw new Error('Identificativo autofattura collegata non valido.');
  }
  const aliquotaIvaAutofattura = Number(expense.aliquotaIvaAutofattura || 0);
  if (linkedAutofatturaType
    && (!isFinite(aliquotaIvaAutofattura) || aliquotaIvaAutofattura <= 0 || aliquotaIvaAutofattura > 100)) {
    throw new Error('Aliquota IVA per l’autofattura collegata non valida.');
  }
  const sourceLines = Array.isArray(expense.righe) && expense.righe.length
    ? expense.righe
    : [{ conto: expense.conto, imponibile: expense.imponibile, aliquotaIva: expense.aliquotaIva }];
  if (sourceLines.length < 1 || sourceLines.length > 100) throw new Error('Numero di voci di costo non valido.');
  const righe = sourceLines.map(line => {
    const imponibileCents = Math.round(Number(line.imponibile) * 100);
    const rate = Number(line.aliquotaIva);
    const conto = sanitizeString_(line.conto);
    if (!conto || !isFinite(imponibileCents) || imponibileCents <= 0 || !isFinite(rate) || rate < 0 || rate > 100) {
      throw new Error('Voce di costo o aliquota IVA non valida.');
    }
    return {
      id: String(line.id || ''),
      conto: conto,
      descrizione: sanitizeString_(line.descrizione),
      imponibile: imponibileCents / 100,
      aliquotaIva: rate,
      imponibileCents: imponibileCents,
      ivaCents: Math.round(imponibileCents * rate / 100)
    };
  });
  const imponibileCents = righe.reduce((sum, line) => sum + line.imponibileCents, 0);
  const ivaCents = righe.reduce((sum, line) => sum + line.ivaCents, 0);
  const totaleCents = imponibileCents + ivaCents;
  const declaredAmounts = {
    imponibileDocumentoDichiarato: expense.imponibileDocumentoDichiarato,
    ivaDocumentoDichiarata: expense.ivaDocumentoDichiarata,
    totaleDocumentoDichiarato: expense.totaleDocumentoDichiarato
  };
  Object.keys(declaredAmounts).forEach(key => {
    if (declaredAmounts[key] !== undefined
      && (!isFinite(Number(declaredAmounts[key])) || Number(declaredAmounts[key]) < 0)) {
      throw new Error('Riepilogo importi XML non valido.');
    }
    if (declaredAmounts[key] !== undefined) declaredAmounts[key] = Math.round(Number(declaredAmounts[key]) * 100) / 100;
  });
  const supplier = normalizeCustomer_(expense.fornitore);
  const allowedExpenseTypes = ['fattura', 'ricevuta', 'spesa personale'];
  const tipo = String(expense.tipo || 'fattura');
  if (allowedExpenseTypes.indexOf(tipo) < 0) throw new Error('Tipologia di spesa non valida.');
  const descrizione = sanitizeString_(expense.descrizione);
  if (!descrizione) throw new Error('Oggetto della spesa obbligatorio.');
  const attachment = expense.allegato || null;
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
    const movementsSpreadsheet = getMovementSpreadsheetForSession_(token, spreadsheetId);
    if (!spreadsheet) throw new Error('Il progetto Apps Script non è collegato al foglio contabile.');
    const sheet = getOrCreateSheet_(spreadsheet, 'Spese', [
      'ID', 'Anno', 'Data', 'Fornitore', 'Totale', 'Documento', 'Stato', 'Dettaglio JSON'
    ]);
    const lastRow = sheet.getLastRow();
    const existingRows = lastRow < 2 ? [] : sheet.getRange(2, 1, lastRow - 1, 8).getValues();
    const existing = existingRows.find(row => row[0] === id);
    if (existing && existing[6] === 'registrata') return JSON.parse(existing[7]);
    saveBusinessCounterpartyRow_(spreadsheet, 'Fornitori', supplier);

    let issued = existing ? JSON.parse(existing[7]) : null;
    let rowIndex = existing ? existingRows.indexOf(existing) + 2 : 0;
    let savedAttachment = issued && issued.allegatoSalvato || null;
    if (!existing && attachment) {
      const mimeType = String(attachment.mimeType || '');
      const allowedTypes = ['application/pdf', 'image/jpeg', 'image/png'];
      const base64 = String(attachment.base64 || '');
      if (allowedTypes.indexOf(mimeType) < 0 || base64.length > 11200000) throw new Error('Allegato non valido o superiore a 8 MB.');
      const bytes = Utilities.base64Decode(base64);
      if (bytes.length > 8 * 1024 * 1024) throw new Error('L’allegato supera il limite di 8 MB.');
      const name = sanitizeString_(attachment.nome).replace(/[\\/:*?"<>|]/g, '_') || 'documento';
      const blob = Utilities.newBlob(bytes, mimeType, name);
      const folder = getExpenseUploadFolder_(token, spreadsheetId);
      const file = folder.createFile(blob);
      savedAttachment = { nome: name, mimeType: mimeType, url: file.getUrl() };
    }

    const year = data.slice(0, 4);
    if (!issued) {
      issued = {
        id: id, tipo: tipo, data: data, numeroDocumento: sanitizeString_(expense.numeroDocumento),
        tipoDocumento: tipoDocumento, dataScadenza: dataScadenza,
        imponibileDocumentoDichiarato: declaredAmounts.imponibileDocumentoDichiarato,
        ivaDocumentoDichiarata: declaredAmounts.ivaDocumentoDichiarata,
        totaleDocumentoDichiarato: declaredAmounts.totaleDocumentoDichiarato,
        fornitore: supplier, descrizione: descrizione, righe: righe.map(line => ({
          id: line.id, conto: line.conto, descrizione: line.descrizione,
          imponibile: line.imponibile, aliquotaIva: line.aliquotaIva
        })),
        conto: righe[0].conto, imponibile: imponibileCents / 100, aliquotaIva: righe[0].aliquotaIva,
        iva: ivaCents / 100, totale: totaleCents / 100,
        linkedAutofatturaId: linkedAutofatturaId,
        linkedAutofatturaType: linkedAutofatturaType || undefined,
        aliquotaIvaAutofattura: aliquotaIvaAutofattura || undefined,
        note: sanitizeString_(expense.note), stato: 'da pagare',
        allegatoSalvato: savedAttachment,
        conti: {
          ivaCredito: sanitizeString_((expense.conti || {}).ivaCredito) || 'IVA a credito',
          fornitori: sanitizeString_((expense.conti || {}).fornitori) || 'Debiti v/fornitori',
          gestione: sanitizeString_((expense.conti || {}).gestione) || 'Tipica'
        }
      };
      rowIndex = sheet.getLastRow() + 1;
      sheet.getRange(rowIndex, 1, 1, 8).setValues([[
        id, year, data, supplier.ragioneSociale, totaleCents / 100,
        issued.numeroDocumento, 'in elaborazione', JSON.stringify(issued)
      ]]);
    }
    const ledger = getEntityLedgerSheet_(movementsSpreadsheet, year, spreadsheetId);
    ensureMovementHeaders_(ledger);
    const accounts = issued.conti || expense.conti || {};
    const vatAccount = sanitizeString_(accounts.ivaCredito) || 'IVA a credito';
    const supplierAccount = sanitizeString_(accounts.fornitori) || 'Debiti v/fornitori';
    const management = sanitizeString_(accounts.gestione) || 'Tipica';
    const isCreditNote = tipoDocumento === 'TD04';
    const movements = isCreditNote
      ? [
          { conto: supplierAccount, gestione: '', dare: totaleCents / 100, avere: 0 },
          ...righe.map(line => ({ conto: line.conto, gestione: management, dare: 0, avere: line.imponibile })),
          ...(ivaCents > 0 ? [{ conto: vatAccount, gestione: '', dare: 0, avere: ivaCents / 100 }] : [])
        ]
      : [
          ...righe.map(line => ({ conto: line.conto, gestione: management, dare: line.imponibile, avere: 0 })),
          ...(ivaCents > 0 ? [{ conto: vatAccount, gestione: '', dare: ivaCents / 100, avere: 0 }] : []),
          { conto: supplierAccount, gestione: '', dare: 0, avere: totaleCents / 100 }
        ];
    const journalRows = movements.map(movement => [
      data, id, movement.conto,
      ((isCreditNote ? 'Nota di credito fornitore ' : 'Fattura fornitore ')
        + (issued.numeroDocumento || '') + ' - ' + supplier.ragioneSociale).slice(0, 200),
      movement.gestione, movement.dare, movement.avere, 'expense', issued.id
    ]);
    if (!ledgerHasTransaction_(ledger, id)) {
      writeMovementRows_(ledger, journalRows);
    }
    sheet.getRange(rowIndex, 5, 1, 4).setValues([[
      issued.totale, issued.numeroDocumento, 'registrata', JSON.stringify(issued)
    ]]);
    SpreadsheetApp.flush();
    return issued;
  } finally {
    lock.releaseLock();
  }
}

function getExpenseUploadFolder_(token, spreadsheetId) {
  const session = requireSession_(token);
  if (spreadsheetId) {
    const entity = getEntityRecordBySpreadsheetId_(spreadsheetId);
    const entityFolder = DriveApp.getFolderById(entity.folderId);
    const folders = entityFolder.getFoldersByName('Allegati spese');
    return folders.hasNext() ? folders.next() : entityFolder.createFolder('Allegati spese');
  }
  if (!session.user.expenseFolderId) {
    const folder = DriveApp.createFolder('Allegati Spese - ' + session.user.username);
    session.user.expenseFolderId = folder.getId();
    saveSessionUser_(session);
  }
  return DriveApp.getFolderById(session.user.expenseFolderId);
}

function getWorkspaceSetupStatus_(token) {
  const session = requireSession_(token);
  return {
    setupRequired: !session.user.workspaceReady,
    username: session.user.username,
    gasOwnerEmail: String(
      PropertiesService.getScriptProperties().getProperty('APP_GAS_OWNER_EMAIL') || ''
    ).trim()
  };
}

function getWorkspaceSetupStatus(token) {
  return getWorkspaceSetupStatus_(token);
}

function initializeWorkspace(token, workspaceFolder) {
  return initializeWorkspace_(token, workspaceFolder);
}

function initializeWorkspace_(token, workspaceFolderInput) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const session = requireSession_(token);
    if (session.user.workspaceReady) {
      return {
        setupRequired: false,
        folderUrl: session.user.rootFolderId
          ? DriveApp.getFolderById(session.user.rootFolderId).getUrl()
          : '',
        spreadsheetUrl: SpreadsheetApp.openById(session.user.spreadsheetId).getUrl()
      };
    }

    const workspaceFolderId = folderIdFromInput_(workspaceFolderInput);
    if (session.user.setupRootFolderId
      && session.user.setupRootFolderId !== workspaceFolderId) {
      throw new Error('Configurazione già avviata in un’altra cartella. Riprendi usando la stessa destinazione.');
    }
    session.user.setupRootFolderId = workspaceFolderId;
    session.user.rootFolderId = workspaceFolderId;
    saveSessionUser_(session);

    const rootFolder = DriveApp.getFolderById(session.user.rootFolderId);
    const accountingFolder = getOrCreateWorkspaceFolder_(session, rootFolder, 'Contabilità', 'accountingFolderId');
    getOrCreateWorkspaceFolder_(session, rootFolder, 'Fatture emesse', 'invoicesFolderId');
    getOrCreateWorkspaceFolder_(session, rootFolder, 'Ricevute', 'receiptsFolderId');
    getOrCreateWorkspaceFolder_(session, rootFolder, 'Estratti conto', 'bankStatementsFolderId');
    getOrCreateWorkspaceFolder_(session, rootFolder, 'Spese', 'expensesFolderId');
    const documentsFolder = getOrCreateWorkspaceFolder_(session, rootFolder, 'Documenti', 'documentsFolderId');
    const expenseFolder = getOrCreateWorkspaceFolder_(session, documentsFolder, 'Allegati spese', 'expenseFolderId');

    if (!session.user.spreadsheetId) {
      session.user.spreadsheetId = SpreadsheetApp.create(
        'Gestionale contabile - ' + session.user.username
      ).getId();
      saveSessionUser_(session);
    }
    const spreadsheet = SpreadsheetApp.openById(session.user.spreadsheetId);
    initializeWorkspaceSpreadsheet_(spreadsheet);
    DriveApp.getFileById(session.user.spreadsheetId).moveTo(accountingFolder);
    session.user.expenseFolderId = expenseFolder.getId();
    session.user.workspaceReady = true;
    saveSessionUser_(session);

    return {
      setupRequired: false,
      folderUrl: rootFolder.getUrl(),
      spreadsheetUrl: spreadsheet.getUrl()
    };
  } finally {
    lock.releaseLock();
  }
}

function folderIdFromInput_(input) {
  const value = String(input || '').trim();
  const urlMatch = value.match(/\/folders\/([A-Za-z0-9_-]+)/)
    || value.match(/[?&]id=([A-Za-z0-9_-]+)/);
  const id = urlMatch ? urlMatch[1] : value;
  if (!/^[A-Za-z0-9_-]{10,}$/.test(id)) {
    throw new Error('Inserisci il link o l’ID di una cartella Google Drive valida.');
  }
  return id;
}

function getOrCreateWorkspaceFolder_(session, parent, name, propertyName) {
  if (session.user[propertyName]) {
    return DriveApp.getFolderById(session.user[propertyName]);
  }
  const folder = parent.createFolder(name);
  session.user[propertyName] = folder.getId();
  saveSessionUser_(session);
  return folder;
}

function initializeWorkspaceSpreadsheet_(spreadsheet) {
  const currentYear = new Date().getFullYear();
  const sheets = spreadsheet.getSheets();
  if (sheets.length === 1 && sheets[0].getLastRow() === 0) {
    sheets[0].setName(String(currentYear));
  }
  for (let year = currentYear - 9; year <= currentYear + 1; year += 1) {
    const privateSheetName = String(year);
    if (!spreadsheet.getSheetByName(privateSheetName)) {
      spreadsheet.insertSheet(privateSheetName);
    }
    const businessSheetName = ledgerSheetName_(privateSheetName, 'business');
    if (!spreadsheet.getSheetByName(businessSheetName)) {
      spreadsheet.insertSheet(businessSheetName);
    }
  }
  getOrCreateSheet_(spreadsheet, 'Fatture', [
    'ID', 'Anno', 'Numero', 'Data', 'Cliente', 'Totale', 'Stato', 'Dettaglio JSON'
  ]);
  getOrCreateSheet_(spreadsheet, 'NoteCredito', [
    'ID', 'Anno', 'Numero', 'Fattura origine', 'Data', 'Importo', 'Stato', 'Dettaglio JSON'
  ]);
  getOrCreateSheet_(spreadsheet, 'Clienti', ['ID', 'Dettaglio JSON']);
  getOrCreateSheet_(spreadsheet, 'Fornitori', ['ID', 'Dettaglio JSON']);
  getOrCreateSheet_(spreadsheet, 'Spese', [
    'ID', 'Anno', 'Data', 'Fornitore', 'Totale', 'Documento', 'Stato', 'Dettaglio JSON'
  ]);
}

function getSpreadsheetForSession_(token, spreadsheetId) {
  const session = requireSession_(token);
  if (spreadsheetId) {
    const entity = getEntityRecordBySpreadsheetId_(spreadsheetId);
    if (!getEntityMembership_(session.user.userId, entity.id)) {
      throw new Error(AUTH_PERMISSION_DENIED_);
    }
    return SpreadsheetApp.openById(entity.structureSpreadsheetId);
  }
  if (!session.user.workspaceReady || !session.user.spreadsheetId) {
    throw new Error('BUSINESS_SETUP_REQUIRED');
  }
  return SpreadsheetApp.openById(session.user.spreadsheetId);
}

function getMovementSpreadsheetForSession_(token, spreadsheetId) {
  const session = requireSession_(token);
  if (spreadsheetId) {
    const entity = getEntityRecordBySpreadsheetId_(spreadsheetId);
    if (!getEntityMembership_(session.user.userId, entity.id)) {
      throw new Error(AUTH_PERMISSION_DENIED_);
    }
    return SpreadsheetApp.openById(entity.movementsSpreadsheetId);
  }
  if (!session.user.workspaceReady || !session.user.spreadsheetId) {
    throw new Error('BUSINESS_SETUP_REQUIRED');
  }
  return SpreadsheetApp.openById(session.user.spreadsheetId);
}

function getEntityLedgerSheet_(spreadsheet, year, spreadsheetId) {
  return spreadsheetId
    ? getOrCreateEntityYearSheet_(spreadsheet, year)
    : getOrCreateSheet_(spreadsheet, ledgerSheetName_(year, 'business'));
}

function ensureMovementHeaders_(sheet) {
  if (!sheet) return;
  if (sheet.getLastRow() < 1) {
    sheet.getRange(1, 1, 1, ENTITY_MOVEMENT_HEADERS_.length)
      .setValues([ENTITY_MOVEMENT_HEADERS_])
      .setFontWeight('bold');
    sheet.setFrozenRows(1);
    return;
  }
  const width = Math.max(7, sheet.getLastColumn());
  const headers = sheet.getRange(1, 1, 1, width).getValues()[0];
  if (String(headers[0] || '').trim().toLowerCase() !== 'data') return;
  ['Documento_Tipo', 'Documento_ID'].forEach(name => {
    const existingColumn = headers.indexOf(name);
    if (existingColumn >= 0) {
      if (existingColumn < 7) throw new Error('Intestazione documento in una colonna contabile riservata.');
      return;
    }
    let column = headers.findIndex((value, index) => index >= 7 && !String(value || '').trim());
    if (column < 0) column = headers.length;
    sheet.getRange(1, column + 1).setValue(name).setFontWeight('bold');
    headers[column] = name;
  });
}

function writeMovementRows_(sheet, sourceRows) {
  if (!sourceRows.length) return;
  ensureMovementHeaders_(sheet);
  const width = Math.max(ENTITY_MOVEMENT_HEADERS_.length, sheet.getLastColumn());
  const headers = sheet.getRange(1, 1, 1, width).getValues()[0].map(value => String(value || '').trim());
  const documentTypeColumn = headers.indexOf('Documento_Tipo');
  const documentIdColumn = headers.indexOf('Documento_ID');
  if (documentTypeColumn < 7 || documentIdColumn < 7) {
    throw new Error('Intestazioni per i riferimenti ai documenti non disponibili.');
  }
  const rows = sourceRows.map(source => {
    const row = new Array(width).fill('');
    for (let column = 0; column < 7; column += 1) row[column] = source[column];
    row[documentTypeColumn] = source[7] || '';
    row[documentIdColumn] = source[8] || '';
    return row;
  });
  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, width).setValues(rows);
}

function getOrCreateEntityYearSheet_(spreadsheet, year) {
  const sheetName = String(year);
  let sheet = spreadsheet.getSheetByName(sheetName);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(sheetName);
    sheet.getRange(1, 1, 1, ENTITY_MOVEMENT_HEADERS_.length)
      .setValues([ENTITY_MOVEMENT_HEADERS_])
      .setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function issueInvoice_(token, source, spreadsheetId) {
  requireSession_(token);
  const invoice = normalizeInvoice_(source);
  const year = invoice.data.slice(0, 4);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
    const movementsSpreadsheet = getMovementSpreadsheetForSession_(token, spreadsheetId);
    if (!spreadsheet) throw new Error('Il progetto Apps Script non è collegato al foglio contabile.');
    const invoiceSheet = getOrCreateSheet_(spreadsheet, 'Fatture', [
      'ID', 'Anno', 'Numero', 'Data', 'Cliente', 'Totale', 'Stato', 'Dettaglio JSON'
    ]);
    const invoiceRowById = findInvoiceRow_(invoiceSheet, invoice.id);
    const recurringRow = invoice.recurringRuleId && invoice.recurringPeriod
      ? findRecurringInvoiceRow_(invoiceSheet, invoice.recurringRuleId, invoice.recurringPeriod)
      : 0;
    const existingRow = invoiceRowById || recurringRow;
    const existingInvoice = existingRow
      ? JSON.parse(invoiceSheet.getRange(existingRow, 8).getValue())
      : null;
    const ledgerYear = existingInvoice ? String(existingInvoice.data).slice(0, 4) : year;
    const ledgerSheet = getEntityLedgerSheet_(movementsSpreadsheet, ledgerYear, spreadsheetId);
    ensureMovementHeaders_(ledgerSheet);
    let issued;
    let rowIndex = existingRow;

    if (existingRow) {
      issued = existingInvoice;
      if (issued.stato === 'emessa' && ledgerHasTransaction_(ledgerSheet, issued.id)) {
        issued.duplicate = true;
        removeRecurringInvoiceDraftByInvoice_(spreadsheet, invoice);
        return issued;
      }
    } else {
      const number = nextInvoiceNumber_(invoiceSheet, year);
      issued = Object.assign({}, invoice, {
        numero: number,
        stato: 'in elaborazione',
        totali: calculateInvoiceTotals_(invoice)
      });
      rowIndex = invoiceSheet.getLastRow() + 1;
      invoiceSheet.getRange(rowIndex, 1, 1, 8).setValues([[
        issued.id, year, issued.numero, issued.data, issued.cliente.ragioneSociale,
        issued.totali.totale, issued.stato, JSON.stringify(issued)
      ]]);
    }

    if (!ledgerHasTransaction_(ledgerSheet, invoice.id)) {
      const movements = invoiceJournalMovements_(issued);
      const rows = movements.map(movement => [
        issued.data, issued.id, movement.conto, movement.descrizione,
        movement.gestione, movement.dare, movement.avere, 'invoice', issued.id
      ]);
      writeMovementRows_(ledgerSheet, rows);
    }

    issued.stato = 'emessa';
    invoiceSheet.getRange(rowIndex, 6, 1, 3).setValues([[
      issued.totali.totale, issued.stato, JSON.stringify(issued)
    ]]);
    removeRecurringInvoiceDraftByInvoice_(spreadsheet, issued);
    issued.duplicate = false;
    SpreadsheetApp.flush();
    return issued;
  } finally {
    lock.releaseLock();
  }
}

function archiveInvoice_(token, sourceInvoice, pdfBase64, xmlText, spreadsheetId) {
  requireSession_(token);
  const invoice = normalizeInvoice_(sourceInvoice);
  if (!sourceInvoice.numero || sourceInvoice.stato !== 'emessa') {
    throw new Error('Solo una fattura emessa può essere archiviata.');
  }
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(String(pdfBase64 || ''))) {
    throw new Error('Contenuto PDF non valido.');
  }
  if (!xmlText || !/^<\?xml/.test(String(xmlText))) {
    throw new Error('Contenuto XML non valido.');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    let entityFolder;
    if (spreadsheetId) {
      const entity = getEntityRecordBySpreadsheetId_(spreadsheetId);
      if (!entity.folderId) throw new Error('Cartella dell’entità non configurata.');
      entityFolder = DriveApp.getFolderById(entity.folderId);
    } else {
      const session = requireSession_(token);
      if (!session.user.rootFolderId) throw new Error('Cartella workspace non configurata.');
      entityFolder = DriveApp.getFolderById(session.user.rootFolderId);
    }

    const year = String(invoice.data || '').slice(0, 4);
    if (!/^\d{4}$/.test(year)) throw new Error('Anno fattura non valido.');
    const invoicesRoot = getOrCreateNamedFolder_(entityFolder, 'Fatture emesse');
    const yearFolder = getOrCreateNamedFolder_(invoicesRoot, year);
    const pdfFolder = getOrCreateNamedFolder_(yearFolder, 'PDF');
    const xmlFolder = getOrCreateNamedFolder_(yearFolder, 'XML');

    const baseName = String(sourceInvoice.numero).replace(/[\/\\]/g, '-');
    const pdfName = 'Fattura-' + baseName + '.pdf';
    const xmlName = 'Fattura-' + baseName + '.xml';

    const pdfBlob = Utilities.newBlob(
      Utilities.base64Decode(String(pdfBase64)),
      'application/pdf',
      pdfName
    );
    const xmlBlob = Utilities.newBlob(String(xmlText), 'application/xml', xmlName);

    removeNamedFile_(pdfFolder, pdfName);
    removeNamedFile_(xmlFolder, xmlName);
    const pdfFile = pdfFolder.createFile(pdfBlob);
    const xmlFile = xmlFolder.createFile(xmlBlob);

    const archive = {
      folderUrl: yearFolder.getUrl(),
      pdfUrl: pdfFile.getUrl(),
      xmlUrl: xmlFile.getUrl(),
      pdfId: pdfFile.getId(),
      xmlId: xmlFile.getId(),
      dataArchiviazione: new Date().toISOString()
    };

    const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
    const invoiceSheet = spreadsheet && spreadsheet.getSheetByName('Fatture');
    if (invoiceSheet) {
      const rowIndex = findInvoiceRow_(invoiceSheet, invoice.id);
      if (rowIndex) {
        const issued = JSON.parse(invoiceSheet.getRange(rowIndex, 8).getValue());
        issued.archivio = archive;
        invoiceSheet.getRange(rowIndex, 6, 1, 3).setValues([[
          issued.totali.totale,
          'emessa',
          JSON.stringify(issued)
        ]]);
        SpreadsheetApp.flush();
        return issued;
      }
    }
    return Object.assign({}, invoice, {
      numero: sourceInvoice.numero,
      stato: 'emessa',
      totali: calculateInvoiceTotals_(invoice),
      archivio: archive
    });
  } finally {
    lock.releaseLock();
  }
}

function getOrCreateNamedFolder_(parent, name) {
  const folders = parent.getFoldersByName(name);
  if (folders.hasNext()) return folders.next();
  return parent.createFolder(name);
}

function removeNamedFile_(folder, name) {
  const files = folder.getFilesByName(name);
  while (files.hasNext()) files.next().setTrashed(true);
}

function normalizeInvoice_(source) {
  const invoice = source || {};
  const date = String(invoice.data || '');
  const parsedDate = new Date(date + 'T00:00:00.000Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)
    || isNaN(parsedDate.getTime())
    || parsedDate.toISOString().slice(0, 10) !== date) {
    throw new Error('Data fattura non valida.');
  }
  if (!/^[0-9a-f-]{36}$/i.test(String(invoice.id || ''))) throw new Error('ID fattura non valido.');

  const customer = invoice.cliente || {};
  const cliente = {
    id: sanitizeString_(customer.id),
    ragioneSociale: sanitizeString_(customer.ragioneSociale),
    indirizzo: sanitizeString_(customer.indirizzo),
    partitaIva: sanitizeString_(customer.partitaIva),
    email: sanitizeString_(customer.email),
    codiceFiscale: sanitizeString_(customer.codiceFiscale),
    nazione: sanitizeString_(customer.nazione) || 'Italia',
    provincia: sanitizeString_(customer.provincia),
    codiceDestinatario: sanitizeString_(customer.codiceDestinatario),
    pec: sanitizeString_(customer.pec),
    tipologia: sanitizeString_(customer.tipologia),
    cap: sanitizeString_(customer.cap),
    comune: sanitizeString_(customer.comune),
    telefono: sanitizeString_(customer.telefono),
    defaultDiscount: customer.defaultDiscount === undefined || customer.defaultDiscount === null
      ? undefined
      : normalizeClientDiscount_(customer.defaultDiscount),
    serviceRates: customer.serviceRates === undefined
      ? undefined
      : normalizeClientServiceRates_(customer.serviceRates),
    crmNotes: sanitizeString_(customer.crmNotes)
  };
  if (!cliente.ragioneSociale || (!cliente.partitaIva && !cliente.codiceFiscale)) throw new Error('Dati cliente obbligatori mancanti.');
  if (cliente.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cliente.email)) throw new Error('Email cliente non valida.');

  const lines = invoice.linee;
  if (!Array.isArray(lines) || lines.length < 1 || lines.length > 100) throw new Error('Numero di voci fattura non valido.');
  const documentType = sanitizeString_(invoice.documentType || invoice.tipoDocumento) || 'TD01';
  const regimeFiscale = sanitizeString_(invoice.regimeFiscale) || 'RF01';
  const reverseCharge = ['TD16', 'TD17', 'TD18', 'TD19'].includes(documentType);
  const linkedInvoiceNumber = sanitizeString_(invoice.linkedInvoiceNumber);
  const linkedInvoiceDate = String(invoice.linkedInvoiceDate || '');
  if (documentType === 'TD04') {
    const linkedDate = new Date(linkedInvoiceDate + 'T00:00:00.000Z');
    if (!linkedInvoiceNumber
      || !/^\d{4}-\d{2}-\d{2}$/.test(linkedInvoiceDate)
      || isNaN(linkedDate.getTime())
      || linkedDate.toISOString().slice(0, 10) !== linkedInvoiceDate) {
      throw new Error('Riferimento alla fattura originaria non valido per la nota di credito.');
    }
  }
  const linee = lines.map(line => {
    const quantita = Number(line.quantita);
    const prezzoUnitario = Number(line.prezzoUnitario);
    const prezzoBaseUnitario = line.prezzoBaseUnitario === undefined
      ? undefined
      : Number(line.prezzoBaseUnitario);
    const scontoUnitario = line.scontoUnitario === undefined
      ? prezzoBaseUnitario === undefined
        ? undefined
        : Math.round((prezzoBaseUnitario - prezzoUnitario) * 100) / 100
      : Number(line.scontoUnitario);
    const scontoPercentuale = line.scontoPercentuale === undefined
      ? undefined
      : Number(line.scontoPercentuale);
    const descrizione = sanitizeString_(line.descrizione);
    const sourceRate = line.aliquotaIva === undefined || line.aliquotaIva === null
      ? Number(invoice.aliquotaIva)
      : Number(line.aliquotaIva);
    const aliquotaIva = regimeFiscale === 'RF19' && !reverseCharge ? 0 : sourceRate;
    if (!descrizione || !isFinite(quantita) || quantita <= 0 || !isFinite(prezzoUnitario) || prezzoUnitario < 0) {
      throw new Error('Voce fattura non valida.');
    }
    if (prezzoBaseUnitario !== undefined
      && (!isFinite(prezzoBaseUnitario) || prezzoBaseUnitario < prezzoUnitario)) {
      throw new Error('Prezzo base fattura non valido.');
    }
    if (scontoPercentuale !== undefined && scontoPercentuale > 0 && prezzoBaseUnitario === undefined) {
      throw new Error('Il prezzo base è obbligatorio per tracciare lo sconto percentuale.');
    }
    if (scontoUnitario !== undefined
      && (!isFinite(scontoUnitario) || scontoUnitario < 0
        || (scontoUnitario > 0 && prezzoBaseUnitario === undefined)
        || (prezzoBaseUnitario !== undefined && scontoUnitario > prezzoBaseUnitario)
        || (prezzoBaseUnitario !== undefined
          && Math.abs(scontoUnitario - Math.round((prezzoBaseUnitario - prezzoUnitario) * 100) / 100) > 0.01))) {
      throw new Error('Sconto unitario fattura non valido.');
    }
    if (scontoPercentuale !== undefined
      && (!isFinite(scontoPercentuale) || scontoPercentuale < 0 || scontoPercentuale > 100)) {
      throw new Error('Sconto percentuale fattura non valido.');
    }
    if (scontoPercentuale !== undefined && prezzoBaseUnitario !== undefined
      && Math.abs(prezzoUnitario - Math.round(prezzoBaseUnitario * (1 - scontoPercentuale / 100) * 100) / 100) > 0.01) {
      throw new Error('Lo sconto percentuale non corrisponde al prezzo unitario fattura.');
    }
    if (!isFinite(aliquotaIva) || aliquotaIva < 0 || aliquotaIva > 100) throw new Error('Aliquota IVA fattura non valida.');
    return {
      id: String(line.id || ''),
      descrizione,
      quantita,
      prezzoUnitario,
      serviceId: sanitizeString_(line.serviceId),
      prezzoBaseUnitario: prezzoBaseUnitario,
      scontoPercentuale: scontoPercentuale,
      scontoUnitario: scontoUnitario,
      originePrezzo: ['tariffa_cliente', 'catalogo', 'manuale'].includes(line.originePrezzo)
        ? line.originePrezzo
        : undefined,
      aliquotaIva,
      revenueAccount: sanitizeString_(line.revenueAccount),
      costAccount: sanitizeString_(line.costAccount),
      atecoCode: sanitizeString_(line.atecoCode),
      naturaIva: sanitizeString_(line.naturaIva),
      riferimentoAmministrazione: sanitizeString_(line.riferimentoAmministrazione)
    };
  });

  const rates = {
    aliquotaIva: Number(invoice.aliquotaIva),
    aliquotaCassa: Number(invoice.aliquotaCassa),
    aliquotaRitenuta: Number(invoice.aliquotaRitenuta)
  };
  Object.keys(rates).forEach(key => {
    if (!isFinite(rates[key]) || rates[key] < 0 || rates[key] > 100) throw new Error('Aliquota fattura non valida.');
  });
  const sourceAccounts = invoice.conti || {};
  const conti = {
    clienti: sanitizeString_(sourceAccounts.clienti),
    ricavi: sanitizeString_(sourceAccounts.ricavi),
    iva: sanitizeString_(sourceAccounts.iva),
    ritenute: sanitizeString_(sourceAccounts.ritenute),
    cassa: sanitizeString_(sourceAccounts.cassa),
    gestione: sanitizeString_(sourceAccounts.gestione),
    bollo: sanitizeString_(sourceAccounts.bollo) || 'Debiti per imposta di bollo',
    incassi: sanitizeString_(sourceAccounts.incassi),
    costi: sanitizeString_(sourceAccounts.costi),
    ivaCredito: sanitizeString_(sourceAccounts.ivaCredito),
    fornitori: sanitizeString_(sourceAccounts.fornitori),
    ivaAutofatture: sanitizeString_(sourceAccounts.ivaAutofatture)
  };
  if (['clienti', 'ricavi', 'iva', 'ritenute', 'cassa', 'gestione'].some(key => !conti[key])) throw new Error('Mappatura contabile fattura incompleta.');

  const payment = invoice.pagamento || {};
  const scadenza = String(payment.scadenza || '');
  if (scadenza) {
    const dueDate = new Date(scadenza + 'T00:00:00.000Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(scadenza)
      || isNaN(dueDate.getTime())
      || dueDate.toISOString().slice(0, 10) !== scadenza) throw new Error('Data di scadenza non valida.');
  }
  const pagamento = {
    metodo: sanitizeString_(payment.metodo),
    scadenza: scadenza,
    incassata: payment.incassata === true
  };
  const payments = (Array.isArray(invoice.payments) ? invoice.payments : []).map(item => {
    const itemData = String(item && item.data || '');
    const itemDate = new Date(itemData + 'T00:00:00.000Z');
    const itemAmountCents = Math.round(Number(item && item.importo) * 100);
    const itemAccount = sanitizeString_(item && item.conto);
    const linkedTransactionId = String(item && item.linkedTransactionId || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(itemData)
      || isNaN(itemDate.getTime())
      || itemDate.toISOString().slice(0, 10) !== itemData
      || !isFinite(itemAmountCents)
      || itemAmountCents <= 0
      || !itemAccount
      || (linkedTransactionId && !/^[0-9a-f-]{36}$/i.test(linkedTransactionId))) {
      throw new Error('Dati pagamento fattura non validi.');
    }
    return {
      data: itemData,
      importo: itemAmountCents / 100,
      conto: itemAccount,
      linkedTransactionId: linkedTransactionId || undefined
    };
  });
  const stampSource = invoice.marcaDaBollo || {};
  const bolloRiaddebitatoAlCliente = invoice.bolloRiaddebitatoAlCliente === true
    || stampSource.addebitata === true;
  const marcaDaBollo = {
    addebitata: bolloRiaddebitatoAlCliente,
    dovuta: stampSource.dovuta === undefined ? undefined : stampSource.dovuta === true,
    importo: Number(stampSource.importo || 2),
    identificativo: sanitizeString_(stampSource.identificativo)
  };
  if ((marcaDaBollo.addebitata || marcaDaBollo.dovuta)
    && (!isFinite(marcaDaBollo.importo) || marcaDaBollo.importo <= 0 || !conti.bollo)) {
    throw new Error('Marca da bollo o conto contabile non valido.');
  }
  if (pagamento.incassata && !conti.incassi) throw new Error('Configura il conto per gli incassi già ricevuti.');
  const recurringRuleId = sanitizeString_(invoice.recurringRuleId);
  const recurringPeriod = sanitizeString_(invoice.recurringPeriod);
  if (Boolean(recurringRuleId) !== Boolean(recurringPeriod)
    || (recurringPeriod && !/^\d{4}-\d{2}$/.test(recurringPeriod))) {
    throw new Error('Riferimento alla regola ricorrente non valido.');
  }

  const normalized = {
    id: String(invoice.id), data: date, cliente, linee,
    documentType: documentType,
    tipoDocumento: documentType,
    regimeFiscale,
    revenueAccount: sanitizeString_(invoice.revenueAccount) || conti.ricavi,
    costAccount: sanitizeString_(invoice.costAccount),
    atecoCode: sanitizeString_(invoice.atecoCode),
    contributionType: sanitizeString_(invoice.contributionType),
    contributionCode: sanitizeString_(invoice.contributionCode),
    ritenutaAttiva: regimeFiscale === 'RF19'
      ? false
      : invoice.ritenutaAttiva === undefined ? rates.aliquotaRitenuta > 0 : invoice.ritenutaAttiva === true,
    bolloRiaddebitatoAlCliente,
    payments: payments,
    linkedIssueTransactionId: sanitizeString_(invoice.linkedIssueTransactionId) || String(invoice.id),
    linkedInvoiceNumber: linkedInvoiceNumber,
    linkedInvoiceDate: linkedInvoiceDate,
    recurringRuleId: recurringRuleId,
    recurringPeriod: recurringPeriod,
    dataRicezione: sanitizeString_(invoice.dataRicezione),
    numeroDocumento: sanitizeString_(invoice.numeroDocumento),
    causale: sanitizeString_(invoice.causale),
    divisa: sanitizeString_(invoice.divisa) || 'EUR',
    aliquotaIva: rates.aliquotaIva,
    aliquotaCassa: rates.aliquotaCassa,
    aliquotaRitenuta: rates.aliquotaRitenuta,
    note: sanitizeString_(invoice.note), conti, pagamento, marcaDaBollo
  };
  const totals = calculateInvoiceTotals_(normalized);
  if (totals.totale <= 0) throw new Error('Totale fattura non valido.');
  return normalized;
}

function calculateInvoiceTotals_(invoice) {
  const taxableByRate = new Map();
  invoice.linee.forEach(line => {
    const cents = Math.round((line.quantita * line.prezzoUnitario + Number.EPSILON) * 100);
    taxableByRate.set(line.aliquotaIva, (taxableByRate.get(line.aliquotaIva) || 0) + cents);
  });
  const base = Array.from(taxableByRate.values()).reduce((sum, cents) => sum + cents, 0);
  const contribution = Math.round(base * invoice.aliquotaCassa / 100);
  const vatBase = base + contribution;
  const rates = Array.from(taxableByRate.entries()).sort((left, right) => left[0] - right[0]);
  let allocatedContribution = 0;
  const ivaPerAliquota = rates.map((entry, index) => {
    const aliquota = entry[0];
    const taxable = entry[1];
    const rateContribution = index === rates.length - 1
      ? contribution - allocatedContribution
      : base > 0 ? Math.round(contribution * taxable / base) : 0;
    allocatedContribution += rateContribution;
    const rateBase = taxable + rateContribution;
    return {
      aliquota: aliquota,
      baseIva: rateBase / 100,
      iva: Math.round(rateBase * aliquota / 100) / 100
    };
  });
  const vat = ivaPerAliquota.reduce((sum, item) => sum + Math.round(item.iva * 100), 0);
  const withholding = invoice.ritenutaAttiva === false || invoice.regimeFiscale === 'RF19'
    ? 0
    : Math.round(base * invoice.aliquotaRitenuta / 100);
  const exempt = Array.from(taxableByRate.entries())
    .filter(entry => entry[0] === 0)
    .reduce((sum, entry) => sum + entry[1], 0);
  const reverseCharge = ['TD16', 'TD17', 'TD18', 'TD19'].includes(invoice.documentType);
  const stampDutyDue = invoice.marcaDaBollo && invoice.marcaDaBollo.dovuta !== undefined
    ? invoice.marcaDaBollo.dovuta
    : !reverseCharge && (invoice.regimeFiscale === 'RF19' ? base : exempt) > 7747;
  const stampDuty = stampDutyDue
    ? Math.round(Number(invoice.marcaDaBollo && invoice.marcaDaBollo.importo || 2) * 100)
    : 0;
  const stampDutyRecharged = invoice.bolloRiaddebitatoAlCliente === true
    || Boolean(invoice.marcaDaBollo && invoice.marcaDaBollo.addebitata);
  return {
    imponibile: base / 100,
    cassa: contribution / 100,
    baseIva: vatBase / 100,
    iva: vat / 100,
    ivaPerAliquota: ivaPerAliquota,
    ritenuta: withholding / 100,
    bollo: stampDuty / 100,
    bolloRiaddebitato: stampDutyRecharged && stampDuty > 0,
    totale: (base + contribution + vat - withholding + (stampDutyRecharged ? stampDuty : 0)) / 100
  };
}

function invoiceJournalMovements_(invoice) {
  const totals = invoice.totali;
  const accounts = invoice.conti;
  const documentType = invoice.documentType || invoice.tipoDocumento || 'TD01';
  const reverseCharge = ['TD16', 'TD17', 'TD18', 'TD19'].includes(documentType);
  const description = ((reverseCharge ? 'Autofattura' : documentType === 'TD04' ? 'Nota di credito' : 'Fattura')
    + ' ' + invoice.numero + ' - ' + invoice.cliente.ragioneSociale).slice(0, 200);
  const movements = [];
  const cents = amount => Math.round((Number(amount) + Number.EPSILON) * 100);
  const amount = value => Number((value / 100).toFixed(2));

  if (reverseCharge) {
    const flat = invoice.regimeFiscale === 'RF19';
    const costs = new Map();
    invoice.linee.forEach(line => {
      const account = line.costAccount || invoice.costAccount || accounts.costi || 'Costi per acquisti';
      costs.set(account, (costs.get(account) || 0) + cents(line.quantita * line.prezzoUnitario));
    });
    if (flat && totals.iva > 0) {
      const account = invoice.costAccount || accounts.costi || 'Costi per acquisti';
      costs.set(account, (costs.get(account) || 0) + cents(totals.iva));
    }
    costs.forEach((value, account) => movements.push({
      conto: account, descrizione: description, gestione: accounts.gestione,
      dare: amount(value), avere: 0
    }));
    if (!flat && totals.iva > 0) movements.push({
      conto: accounts.ivaCredito || 'IVA a credito', descrizione: description,
      gestione: '', dare: totals.iva, avere: 0
    });
    if (totals.imponibile > 0) movements.push({
      conto: accounts.fornitori || 'Debiti v/fornitori', descrizione: description,
      gestione: '', dare: 0, avere: totals.imponibile
    });
    if (totals.iva > 0) movements.push({
      conto: flat ? accounts.ivaAutofatture || 'Debito IVA autofatture' : accounts.iva,
      descrizione: description, gestione: '', dare: 0, avere: totals.iva
    });
    return movements;
  }

  movements.push({
    conto: invoice.pagamento && invoice.pagamento.incassata ? accounts.incassi || accounts.clienti : accounts.clienti,
    descrizione: description, gestione: '', dare: totals.totale, avere: 0
  });
  if (totals.ritenuta > 0) movements.push({ conto: accounts.ritenute, descrizione: description, gestione: '', dare: totals.ritenuta, avere: 0 });
  const revenue = new Map();
  invoice.linee.forEach(line => {
    const account = line.revenueAccount || invoice.revenueAccount || accounts.ricavi;
    revenue.set(account, (revenue.get(account) || 0) + cents(line.quantita * line.prezzoUnitario));
  });
  revenue.forEach((value, account) => movements.push({
    conto: account, descrizione: description, gestione: accounts.gestione,
    dare: 0, avere: amount(value)
  }));
  if (totals.cassa > 0) movements.push({ conto: accounts.cassa, descrizione: description, gestione: accounts.gestione, dare: 0, avere: totals.cassa });
  if (totals.iva > 0) movements.push({ conto: accounts.iva, descrizione: description, gestione: '', dare: 0, avere: totals.iva });
  if (totals.bollo > 0) {
    if (!totals.bolloRiaddebitato) movements.push({
      conto: accounts.costi || 'Imposte e tasse indirette', descrizione: description,
      gestione: accounts.gestione, dare: totals.bollo, avere: 0
    });
    movements.push({
      conto: accounts.bollo || 'Debiti per imposta di bollo', descrizione: description,
      gestione: '', dare: 0, avere: totals.bollo
    });
  }
  if (documentType === 'TD04') {
    return movements.map(movement => ({
      ...movement, dare: movement.avere, avere: movement.dare
    }));
  }
  return movements;
}

function getOrCreateSheet_(spreadsheet, name, headers) {
  let sheet = spreadsheet.getSheetByName(name);
  if (!sheet) sheet = spreadsheet.insertSheet(name);
  if (headers && sheet.getLastRow() === 0) sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  return sheet;
}

function findInvoiceRow_(sheet, id) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;
  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues().flat();
  const index = ids.indexOf(id);
  return index < 0 ? 0 : index + 2;
}

function nextInvoiceNumber_(sheet, year) {
  const lastRow = sheet.getLastRow();
  const numbers = lastRow < 2 ? [] : sheet.getRange(2, 3, lastRow - 1, 1).getValues().flat();
  const prefix = year + '/';
  const sequence = numbers.reduce((highest, value) => {
    const match = String(value).match(new RegExp('^' + year + '/(\\d+)$'));
    return match ? Math.max(highest, Number(match[1])) : highest;
  }, 0) + 1;
  return prefix + String(sequence).padStart(4, '0');
}

function ledgerHasTransaction_(sheet, id) {
  const lastRow = sheet.getLastRow();
  return lastRow > 0 && sheet.getRange(1, 2, lastRow, 1).getValues().flat().includes(id);
}

function jsonResponse_(body) {
  return ContentService.createTextOutput(JSON.stringify(body))
    .setMimeType(ContentService.MimeType.JSON);
}

function include_(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

function getDashboardData(token, anno) {
  const session = requireSession_(token);
  requireAnyEntityPermission_(session, 'dashboard.view');

  const year = String(anno || '');
  if (!/^\d{4}$/.test(year)) {
    throw new Error('Anno non valido.');
  }

  const spreadsheet = getSpreadsheetForSession_(token);
  if (!spreadsheet) {
    throw new Error('Il progetto Apps Script deve essere collegato al foglio contabile.');
  }

  const sheet = spreadsheet.getSheetByName(year);
  if (!sheet) {
    throw new Error(`Non esiste un foglio per l'anno ${year}.`);
  }

  const lastRow = sheet.getLastRow();
  const rows = lastRow ? sheet.getRange(1, 1, lastRow, 7).getValues() : [];
  const transactions = parseTransactions_(rows);

  const monthlyReport = generateMonthlyReport_(transactions);
  const timeline = generateTimeSeries_(transactions);
  const gestioni = generateGestioniReport_(transactions);
  const positions = generateOpenPositions_(transactions);

  return {
    saldi: calculateBalances_(transactions),
    timeline: timeline,
    report: monthlyReport,
    gestioni: gestioni,
    dettaglio: positions
  };
}

function authorizeSpreadsheet_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) {
    throw new Error('Il progetto Apps Script deve essere collegato al foglio contabile.');
  }
  spreadsheet.getSheets();
  DriveApp.getRootFolder().getName();
  const ownerEmail = String(
    PropertiesService.getScriptProperties().getProperty('APP_GAS_OWNER_EMAIL') || ''
  ).trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) {
    throw new Error('Imposta APP_GAS_OWNER_EMAIL nelle proprietà script con l’account Google che esegue il deployment.');
  }
}