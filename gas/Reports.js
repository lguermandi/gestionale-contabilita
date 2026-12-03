const REPORT_MONTHS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];
const MONITORED_ACCOUNTS = ['crediti v/altri', 'crediti v/genitori', 'debiti v/altri', 'debiti diversi'];

function parseTransactions_(rows) {
  const transactions = [];
  let entries = [];
  let runningDare = 0;
  let runningAvere = 0;
  let counter = 1;
  const transactionIds = new Set();
  const header = rows.length ? rows[0].map(value => String(value || '').trim()) : [];
  const hasHeader = header[0] && header[0].toLowerCase() === 'data';
  const documentTypeColumn = hasHeader ? header.indexOf('Documento_Tipo') : 7;
  const documentIdColumn = hasHeader ? header.indexOf('Documento_ID') : 8;
  let transactionId = '';
  let relatedDocumentType = '';
  let relatedDocumentId = '';
  let transactionDate = '';

  const finishTransaction = () => {
    if (!entries.length) return;

    const difference = Number((runningDare - runningAvere).toFixed(2));
    if (difference !== 0) {
      console.warn('Trovata una registrazione contabile non quadrata (' + difference.toFixed(2) + ').');
    }

    let id = transactionId || `TX-${transactionDate}-${String(counter).padStart(3, '0')}`;
    if (transactionIds.has(id)) {
      id = `TX-${transactionDate}-${String(counter).padStart(3, '0')}`;
      while (transactionIds.has(id)) {
        id += '-1';
      }
    }
    transactionIds.add(id);
    transactions.push({
      id: id,
      data: transactionDate,
      totale: Number(runningDare.toFixed(2)),
      movimenti: entries,
      ...(relatedDocumentType && relatedDocumentId
        ? { relatedDocumentType: relatedDocumentType, relatedDocumentId: relatedDocumentId }
        : {})
    });

    entries = [];
    runningDare = 0;
    runningAvere = 0;
    transactionId = '';
    relatedDocumentType = '';
    relatedDocumentId = '';
    transactionDate = '';
    counter += 1;
  };

  rows.forEach(row => {
    const dare = Number(row[5]) || 0;
    const avere = Number(row[6]) || 0;
    if (dare === 0 && avere === 0) {
      return;
    }

    const date = formatTransactionDate_(row[0]);
    const rowId = sanitizeString_(row[1]);
    const startsNewTransaction = entries.length > 0 && rowId && transactionId && rowId !== transactionId;
    if (startsNewTransaction) finishTransaction();

    if (entries.length === 0) {
      transactionId = rowId;
      relatedDocumentType = documentTypeColumn >= 0 ? sanitizeString_(row[documentTypeColumn]) : '';
      relatedDocumentId = documentIdColumn >= 0 ? sanitizeString_(row[documentIdColumn]) : '';
      transactionDate = date;
    }
    if (!date) console.warn('Data non valida o assente in colonna A della prima nota.');

    entries.push({
      conto: sanitizeString_(row[2]),
      descrizione: sanitizeString_(row[3]),
      gestione: sanitizeString_(row[4]),
      dare: Number(dare.toFixed(2)),
      avere: Number(avere.toFixed(2))
    });

    runningDare += dare;
    runningAvere += avere;
    if (Math.abs(runningDare - runningAvere) < 0.01 && runningDare > 0) {
      finishTransaction();
    }
  });

  finishTransaction();

  return transactions;
}

function calculateBalances_(transactions) {
  const balances = {};
  transactions.forEach(transaction => transaction.movimenti.forEach(movement => {
    if (!movement.conto) {
      return;
    }
    if (!balances[movement.conto]) {
      balances[movement.conto] = {
        conto: movement.conto,
        totale_dare: 0,
        totale_avere: 0,
        saldo: 0
      };
    }
    balances[movement.conto].totale_dare += movement.dare;
    balances[movement.conto].totale_avere += movement.avere;
  }));

  return Object.values(balances).map(account => {
    account.totale_dare = Number(account.totale_dare.toFixed(2));
    account.totale_avere = Number(account.totale_avere.toFixed(2));
    account.saldo = Number((account.totale_dare - account.totale_avere).toFixed(2));
    return account;
  }).sort((left, right) => left.conto.localeCompare(right.conto));
}

function generateMonthlyReport_(transactions) {
  const matrix = {};
  transactions.forEach(transaction => {
    const month = transaction.data.split('-')[1];
    if (!REPORT_MONTHS.includes(month)) {
      return;
    }
    transaction.movimenti.forEach(movement => {
      if (!movement.gestione || !movement.gestione.trim()) {
        return;
      }
      if (!matrix[movement.conto]) {
        matrix[movement.conto] = {
          conto: movement.conto,
          gestione: movement.gestione,
          totale_anno: 0
        };
        REPORT_MONTHS.forEach(item => matrix[movement.conto][item] = 0);
      }
      const net = movement.dare - movement.avere;
      matrix[movement.conto][month] += net;
      matrix[movement.conto].totale_anno += net;
    });
  });

  return Object.values(matrix).map(row => {
    REPORT_MONTHS.forEach(month => row[month] = Number(row[month].toFixed(2)));
    row.totale_anno = Number(row.totale_anno.toFixed(2));
    return row;
  }).sort((left, right) => left.conto.localeCompare(right.conto));
}

function generateGestioniReport_(transactions) {
  const gestioni = {};
  transactions.forEach(transaction => transaction.movimenti.forEach(movement => {
    if (!movement.gestione || !movement.gestione.trim()) {
      return;
    }
    const name = movement.gestione.toLowerCase();
    if (!gestioni[name]) {
      gestioni[name] = {
        gestione: name,
        totale_costi: 0,
        totale_ricavi: 0,
        utile: 0
      };
    }
    gestioni[name].totale_costi += movement.dare;
    gestioni[name].totale_ricavi += movement.avere;
  }));

  return Object.values(gestioni).map(item => {
    item.totale_costi = Number(item.totale_costi.toFixed(2));
    item.totale_ricavi = Number(item.totale_ricavi.toFixed(2));
    item.utile = Number((item.totale_ricavi - item.totale_costi).toFixed(2));
    item.margine = item.totale_ricavi > 0
      ? `${Number((item.utile / item.totale_ricavi * 100).toFixed(1))}%`
      : 'N/A';
    return item;
  });
}

function generateTimeSeries_(transactions) {
  const daily = {};
  transactions.forEach(transaction => {
    if (!daily[transaction.data]) {
      daily[transaction.data] = [];
    }
    daily[transaction.data].push(...transaction.movimenti);
  });

  const balances = {};
  return Object.keys(daily).sort().map(date => {
    daily[date].forEach(movement => {
      if (!movement.conto) {
        return;
      }
      balances[movement.conto] = (balances[movement.conto] || 0) + movement.dare - movement.avere;
    });

    const snapshot = { data: date };
    Object.keys(balances).forEach(account => {
      if (Math.abs(balances[account]) > 0.01) {
        snapshot[account] = Number(balances[account].toFixed(2));
      }
    });
    return snapshot;
  });
}

function generateOpenPositions_(transactions) {
  const positions = {};
  transactions.forEach(transaction => transaction.movimenti.forEach(movement => {
    if (!movement.conto || !movement.descrizione ||
        !MONITORED_ACCOUNTS.includes(movement.conto.toLowerCase())) {
      return;
    }

    const subject = movement.descrizione.trim();
    if (!subject) {
      return;
    }
    if (!positions[subject]) {
      positions[subject] = {
        soggetto: subject,
        conto_origine: movement.conto,
        totale_dare: 0,
        totale_avere: 0,
        saldo_netto: 0
      };
    }
    positions[subject].totale_dare += movement.dare;
    positions[subject].totale_avere += movement.avere;
  }));

  return Object.values(positions).map(position => {
    position.saldo_netto = Number((position.totale_dare - position.totale_avere).toFixed(2));
    return position;
  }).filter(position => Math.abs(position.saldo_netto) > 0.01)
    .sort((left, right) => right.saldo_netto - left.saldo_netto);
}

function formatTransactionDate_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return normalizeLedgerDate_(value);
}

function sanitizeString_(value) {
  return String(value || '').trim().replace(/[\x00-\x1F\x7F]/g, '').slice(0, 200);
}

function auditPrivateAccountingTransactions_(transactions, accountMappings) {
  const anomalies = [];
  const managementTotals = {};
  const totals = { costs: 0, revenues: 0 };
  const mappings = accountMappings || {};

  (transactions || []).forEach(transaction => {
    let dare = 0;
    let avere = 0;
    transaction.movimenti.forEach(movement => {
      dare += accountingAuditCents_(movement.dare);
      avere += accountingAuditCents_(movement.avere);
    });
    const difference = dare - avere;
    if (difference !== 0) {
      anomalies.push({
        type: 'quadratura',
        data: transaction.data || '',
        riferimento: transaction.id || '',
        descrizione: transaction.movimenti.map(movement => movement.descrizione)
          .filter(Boolean).filter((value, index, values) => values.indexOf(value) === index).join('; '),
        differenza: difference
      });
    }

    transaction.movimenti.forEach(movement => {
      const account = String(movement.conto || '').trim();
      const normalizedAccount = normalizeAccountingAuditAccount_(account);
      const mapping = mappings[normalizedAccount];
      const mappingType = mapping ? normalizeAccountingAuditType_(mapping.tipo) : '';
      const isMappedEconomic = mappingType === 'cost' || mappingType === 'revenue';
      const isEquity = /capitale|cap\.\s*sociale|patrimonio netto|riserv|utile\s+(?:d['’]?esercizio|di esercizio)|perdita\s+(?:d['’]?esercizio|di esercizio)|risultato\s+(?:d['’]?esercizio|esercizio)|titolare/.test(normalizedAccount);
      const hasEconomicName = isPrivateEconomicAccountName_(normalizedAccount);
      const management = String(movement.gestione || '').trim();
      if (isEquity || (!isMappedEconomic && !hasEconomicName && !management)) return;

      const debit = accountingAuditCents_(movement.dare);
      const credit = accountingAuditCents_(movement.avere);
      const costs = mappingType === 'revenue' ? 0
        : mappingType === 'cost' || hasEconomicName && !isMappedEconomic
          ? debit - credit : debit;
      const revenues = mappingType === 'cost' ? 0
        : mappingType === 'revenue' || hasEconomicName && !isMappedEconomic
          ? credit - debit : credit;
      totals.costs += costs;
      totals.revenues += revenues;

      let mappingError = '';
      if (isMappedEconomic && !String(mapping.gestione || '').trim()) {
        mappingError = 'Gestione contabile non configurata per il conto "' + account + '".';
      } else if (isMappedEconomic && management.toLowerCase() !== String(mapping.gestione).trim().toLowerCase()) {
        mappingError = 'Gestione "' + (management || '(vuota)') + '" non corrispondente alla mappatura "' +
          String(mapping.gestione).trim() + '" per il conto "' + account + '".';
      }

      if (!management || mappingError) {
        anomalies.push({
          type: 'gestione',
          data: transaction.data || '',
          riferimento: transaction.id || '',
          descrizione: [account, movement.descrizione].filter(Boolean).join(' - '),
          importo: Math.abs(debit) + Math.abs(credit),
          problema: mappingError || 'Valore economico senza gestione contabile.'
        });
        return;
      }

      const key = management.toLowerCase();
      if (!managementTotals[key]) {
        managementTotals[key] = { gestione: management, costs: 0, revenues: 0 };
      }
      managementTotals[key].costs += costs;
      managementTotals[key].revenues += revenues;
    });
  });

  const summedManagementTotals = Object.keys(managementTotals).reduce((sum, key) => {
    sum.costs += managementTotals[key].costs;
    sum.revenues += managementTotals[key].revenues;
    return sum;
  }, { costs: 0, revenues: 0 });
  if (summedManagementTotals.costs !== totals.costs || summedManagementTotals.revenues !== totals.revenues) {
    anomalies.push({
      type: 'totali-gestioni',
      costi: summedManagementTotals.costs - totals.costs,
      ricavi: summedManagementTotals.revenues - totals.revenues,
      totaleGestito: summedManagementTotals.revenues - summedManagementTotals.costs,
      totaleEconomico: totals.revenues - totals.costs
    });
  }

  return {
    anomalies: anomalies,
    totals: totals,
    managementTotals: Object.keys(managementTotals).map(key => managementTotals[key])
  };
}

function buildPrivateAccountingMappings_(sheet) {
  const mappings = {};
  if (!sheet || sheet.getLastRow() < 2) return mappings;
  const rows = sheet.getDataRange().getValues();
  const headers = rows[0].map(value => String(value || '').trim().toLowerCase());
  const accountIndex = headers.indexOf('descrizione');
  const typeIndex = headers.indexOf('tipo');
  const managementIndex = headers.indexOf('gestione');
  if (accountIndex < 0 || typeIndex < 0 || managementIndex < 0) return mappings;
  rows.slice(1).forEach(row => {
    const account = String(row[accountIndex] || '').trim();
    const type = normalizeAccountingAuditType_(row[typeIndex]);
    if (!account || (type !== 'cost' && type !== 'revenue')) return;
    mappings[normalizeAccountingAuditAccount_(account)] = {
      tipo: type,
      gestione: String(row[managementIndex] || '').trim()
    };
  });
  return mappings;
}

function isPrivateEconomicAccountName_(account) {
  return /\b(ricav\w*|entrate|redditi|provent\w*|costi|spese|utenze|acquisti|vendite|compensi|salari|retribuz\w*|contributi|ammortament\w*|canoni|commissioni|interessi attivi|interessi passivi|assicurazioni|manutenzion\w*|affitti|telefon\w*|internet|viaggi|vitto|alloggi|sanzioni|plusvalenze|minusvalenze|dividendi|rimborsi)\b/.test(account);
}

function normalizeAccountingAuditAccount_(value) {
  return String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

function normalizeAccountingAuditType_(value) {
  const type = normalizeAccountingAuditAccount_(value);
  if (/^(costo|cost|expense)$/.test(type)) return 'cost';
  if (/^(ricavo|revenue|income)$/.test(type)) return 'revenue';
  return '';
}

function accountingAuditCents_(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.round((amount + Number.EPSILON) * 100) : 0;
}
