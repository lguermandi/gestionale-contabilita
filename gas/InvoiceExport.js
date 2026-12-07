const INVOICE_EXPORT_PAGE_SIZE_ = 10;
const INVOICE_EXPORT_MAX_FILE_BYTES_ = 1000000;

function exportInvoiceDocuments_(token, sourceOptions, spreadsheetId) {
  requireSession_(token);
  const options = sourceOptions || {};
  const sourceIds = options.invoiceIds === undefined ? [] : options.invoiceIds;
  if (!Array.isArray(sourceIds) || sourceIds.length > 500) {
    throw new Error('La selezione delle fatture non è valida o supera 500 documenti.');
  }
  const invoiceIds = sourceIds.map(id => String(id || ''));
  if (invoiceIds.some(id => !/^[0-9a-f-]{36}$/i.test(id))) {
    throw new Error('La selezione contiene un identificativo fattura non valido.');
  }
  const requestedIds = new Set(invoiceIds);
  const year = String(options.anno || '');
  if (year && !/^\d{4}$/.test(year)) throw new Error('Anno di esportazione non valido.');
  let dateFrom = options.dataDa ? String(options.dataDa) : '';
  let dateTo = options.dataA ? String(options.dataA) : '';
  if (year) {
    dateFrom = dateFrom || year + '-01-01';
    dateTo = dateTo || year + '-12-31';
  } else if (dateFrom || dateTo) {
    if (!dateFrom && isValidIsoDate_(dateTo)) dateFrom = dateTo.slice(0, 4) + '-01-01';
    if (!dateTo && isValidIsoDate_(dateFrom)) dateTo = dateFrom.slice(0, 4) + '-12-31';
  }
  if (!invoiceIds.length && !year && !dateFrom && !dateTo) {
    throw new Error('Indica un anno, un intervallo di date o le fatture da esportare.');
  }
  if ((dateFrom && !isValidIsoDate_(dateFrom)) || (dateTo && !isValidIsoDate_(dateTo))) {
    throw new Error('Intervallo date di esportazione non valido.');
  }
  if (dateFrom && dateTo && dateFrom > dateTo) throw new Error('La data iniziale supera la data finale.');

  const offset = options.offset === undefined ? 0 : Number(options.offset);
  const limit = options.limit === undefined ? INVOICE_EXPORT_PAGE_SIZE_ : Number(options.limit);
  if (!Number.isInteger(offset) || offset < 0
    || !Number.isInteger(limit) || limit < 1 || limit > INVOICE_EXPORT_PAGE_SIZE_) {
    throw new Error('Paginazione esportazione non valida: massimo 10 documenti per richiesta.');
  }
  const includePdf = options.includePdf !== false;
  const includeXml = options.includeXml !== false;
  const spreadsheet = getSpreadsheetForSession_(token, spreadsheetId);
  const sheet = getOrCreateSheet_(spreadsheet, 'Fatture', [
    'ID', 'Anno', 'Numero', 'Data', 'Cliente', 'Totale', 'Stato', 'Dettaglio JSON'
  ]);
  const allInvoices = sheet.getLastRow() < 2
    ? []
    : sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).getValues()
      .filter(row => row[6] === 'emessa')
      .map(row => JSON.parse(row[7]));
  const documents = allInvoices
    .filter(invoice => !invoiceIds.length || requestedIds.has(invoice.id))
    .filter(invoice => !dateFrom || (invoice.data >= dateFrom && invoice.data <= dateTo))
    .sort((left, right) => String(left.data).localeCompare(String(right.data))
      || String(left.numero).localeCompare(String(right.numero), 'it'));
  const missingInvoiceIds = invoiceIds.filter(id => !documents.some(invoice => invoice.id === id));
  let periodStart = dateFrom;
  let periodEnd = dateTo;
  if (!periodStart && documents.length) {
    const selectedDates = documents.flatMap(invoice => [
      invoice.data,
      ...(Array.isArray(invoice.payments) ? invoice.payments.map(payment => payment.data) : [])
    ]).filter(isValidIsoDate_);
    if (selectedDates.length) {
      periodStart = selectedDates.reduce((earliest, date) => date < earliest ? date : earliest, selectedDates[0]);
      periodEnd = selectedDates.reduce((latest, date) => date > latest ? date : latest, selectedDates[0]);
    } else {
      periodStart = '';
      periodEnd = '';
    }
  }

  const payments = periodStart && periodEnd
    ? allInvoices
      .filter(invoice => !invoiceIds.length || requestedIds.has(invoice.id))
      .flatMap(invoice => (Array.isArray(invoice.payments) ? invoice.payments : [])
        .filter(payment => payment.data >= periodStart && payment.data <= periodEnd)
        .map(payment => ({
          invoiceId: invoice.id,
          invoiceNumber: invoice.numero,
          clientName: invoice.cliente && invoice.cliente.ragioneSociale || '',
          date: payment.data,
          amount: Math.round(Number(payment.importo) * 100) / 100,
          account: payment.conto || '',
          linkedTransactionId: payment.linkedTransactionId || ''
        })))
      .sort((left, right) => left.date.localeCompare(right.date)
        || left.invoiceNumber.localeCompare(right.invoiceNumber, 'it'))
    : [];

  const page = documents.slice(offset, offset + limit).map(invoice => {
    const item = {
      invoice: invoice,
      pdf: null,
      xml: null,
      missing: [],
      errors: []
    };
    if (includePdf) {
      const fileResult = getArchivedInvoiceFile_(invoice.archivio && invoice.archivio.pdfId);
      if (fileResult.missing) item.missing.push('pdf');
      else if (fileResult.error) item.errors.push({ format: 'pdf', message: fileResult.error });
      else item.pdf = fileResult.file;
    }
    if (includeXml) {
      const fileResult = getArchivedInvoiceFile_(invoice.archivio && invoice.archivio.xmlId);
      if (fileResult.missing) item.missing.push('xml');
      else if (fileResult.error) item.errors.push({ format: 'xml', message: fileResult.error });
      else item.xml = fileResult.file;
    }
    return item;
  });

  let transactions = [];
  if (periodStart && periodEnd) {
    const entity = String(options.entity || 'business');
    const history = getTransactionHistory_(token, periodEnd.slice(0, 4), entity, spreadsheetId);
    transactions = history.transactions.filter(transaction => (
      transaction.data >= periodStart && transaction.data <= periodEnd
    ));
  }
  const documentAmountCents = documents.reduce((sum, invoice) => (
    sum + invoiceExportCents_(invoice.totali && invoice.totali.totale) * (invoice.documentType === 'TD04' ? -1 : 1)
  ), 0);
  const taxableAmountCents = documents.reduce((sum, invoice) => (
    sum + invoiceExportCents_(invoice.totali && invoice.totali.imponibile) * (invoice.documentType === 'TD04' ? -1 : 1)
  ), 0);
  const openAmountCents = documents.reduce((sum, invoice) => {
    const documentType = invoice.documentType || invoice.tipoDocumento || 'TD01';
    if (documentType === 'TD04' || ['TD16', 'TD17', 'TD18', 'TD19'].includes(documentType)) return sum;
    const currentPayments = Array.isArray(invoice.payments) ? invoice.payments : [];
    return sum + getDocumentPaymentRemainingCents_('invoice', invoice, currentPayments);
  }, 0);

  return {
    documents: page,
    payments: payments,
    transactions: transactions,
    summary: {
      invoiceCount: documents.length,
      issuedAmount: documentAmountCents / 100,
      taxableAmount: taxableAmountCents / 100,
      collectedAmount: payments.reduce((sum, payment) => sum + invoiceExportCents_(payment.amount), 0) / 100,
      outstandingAmount: openAmountCents / 100
    },
    pagination: {
      offset: offset,
      limit: limit,
      totalDocuments: documents.length,
      nextOffset: offset + page.length < documents.length ? offset + page.length : null
    },
    missingInvoiceIds: missingInvoiceIds
  };
}

function getArchivedInvoiceFile_(fileId) {
  if (!fileId) return { missing: true };
  try {
    const file = DriveApp.getFileById(String(fileId));
    if (file.getSize() > INVOICE_EXPORT_MAX_FILE_BYTES_) {
      return { error: 'Il file supera il limite di 1 MB per singolo documento; scaricalo direttamente da Drive.' };
    }
    const blob = file.getBlob();
    return {
      file: {
        id: file.getId(),
        name: file.getName(),
        mimeType: blob.getContentType(),
        base64: Utilities.base64Encode(blob.getBytes())
      }
    };
  } catch (error) {
    return {
      error: error && error.message
        ? 'Documento Drive non leggibile: ' + String(error.message)
        : 'Documento Drive non leggibile.'
    };
  }
}

function invoiceExportCents_(value) {
  const amount = Number(value);
  if (!isFinite(amount)) throw new Error('Importo non valido nel riepilogo di esportazione.');
  return Math.round((amount + Number.EPSILON) * 100);
}
