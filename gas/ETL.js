const ETL_TEMP_FILE_NAME = 'Temp_Bilancio_Convertito';
const ETL_TEMP_MARKER_KEY = 'managedBy';
const ETL_TEMP_MARKER_VALUE = 'BG2026_ETL';
const ETL_TEMP_FILE_ID_PROPERTY = 'ETL_BG2026_TEMP_FILE_ID';
const ETL_SOURCE_FINGERPRINT_PROPERTY = 'ETL_BG2026_SOURCE_FINGERPRINT';
const ETL_TEMP_MIME_TYPE = 'application/vnd.google-apps.spreadsheet';

function aggiornaDatiDaExcel(options) {
  const force = Boolean(options && options.force);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);

  let newTempFileId = '';
  try {
    const properties = PropertiesService.getScriptProperties();
    const sourceFile = Drive.Files.get(CONFIG.ID_FILE_EXCEL_OPERATIVO, {
      fields: 'id,name,mimeType,modifiedTime,md5Checksum,size,trashed'
    });
    if (sourceFile.trashed) {
      throw new Error('Il file sorgente BG2026 è nel cestino.');
    }

    const sourceFingerprint = getBg2026Fingerprint_(sourceFile);
    const oldTempFileId = properties.getProperty(ETL_TEMP_FILE_ID_PROPERTY) || '';
    const cache = getBg2026Cache_(oldTempFileId);
    const previousFingerprint = properties.getProperty(ETL_SOURCE_FINGERPRINT_PROPERTY);

    if (!force && cache.spreadsheet && previousFingerprint === sourceFingerprint) {
      return false;
    }

    const copiedFile = Drive.Files.copy({
      name: ETL_TEMP_FILE_NAME,
      mimeType: ETL_TEMP_MIME_TYPE,
      appProperties: { [ETL_TEMP_MARKER_KEY]: ETL_TEMP_MARKER_VALUE }
    }, sourceFile.id, { fields: 'id' });
    newTempFileId = copiedFile && copiedFile.id;
    if (!newTempFileId) {
      throw new Error('La conversione del file Excel non ha restituito un ID.');
    }

    const ssTemp = SpreadsheetApp.openById(newTempFileId);
    const foglioOrigine = ssTemp.getSheetByName(CONFIG.NOME_FOGLIO_ORIGINE);
    if (!foglioOrigine) {
      throw new Error("Il foglio '" + CONFIG.NOME_FOGLIO_ORIGINE + "' non è stato trovato nel file Excel.");
    }

    const ultimaRiga = foglioOrigine.getLastRow();
    const ssMaster = SpreadsheetApp.getActiveSpreadsheet();
    let foglioDestinazione = ssMaster.getSheetByName(CONFIG.NOME_FOGLIO_DESTINAZIONE);
    if (!foglioDestinazione) {
      foglioDestinazione = ssMaster.insertSheet(CONFIG.NOME_FOGLIO_DESTINAZIONE);
    }

    if (ultimaRiga > 1) {
      const datiGrezzi = foglioOrigine.getRange(`A2:G${ultimaRiga}`).getValues();
      foglioDestinazione.clearContents();
      foglioDestinazione.getRange(1, 1, datiGrezzi.length, datiGrezzi[0].length).setValues(datiGrezzi);
    }
    SpreadsheetApp.flush();

    if (oldTempFileId && oldTempFileId !== newTempFileId && cache.exists) {
      Drive.Files.delete(oldTempFileId);
    }

    properties.setProperties({
      [ETL_TEMP_FILE_ID_PROPERTY]: newTempFileId,
      [ETL_SOURCE_FINGERPRINT_PROPERTY]: sourceFingerprint
    });
    newTempFileId = '';
    return true;
  } catch (error) {
    if (newTempFileId) {
      try {
        Drive.Files.delete(newTempFileId);
      } catch (cleanupError) {
        console.error('Impossibile eliminare la copia temporanea dopo l\'errore ETL: ' + cleanupError);
      }
    }
    console.error('Errore durante l’ETL: ' + error);
    throw error;
  } finally {
    lock.releaseLock();
  }
}

function getBg2026Fingerprint_(file) {
  return JSON.stringify({
    id: file.id,
    modifiedTime: file.modifiedTime || '',
    md5Checksum: file.md5Checksum || '',
    size: file.size || ''
  });
}

function getBg2026Cache_(fileId) {
  if (!fileId) return { spreadsheet: null, exists: false };

  let file;
  try {
    file = Drive.Files.get(fileId, {
      fields: 'id,mimeType,trashed,appProperties'
    });
  } catch (error) {
    console.warn('La cache ETL BG2026 non è disponibile e verrà ricreata: ' + error);
    return { spreadsheet: null, exists: false };
  }
  if (file.trashed || file.mimeType !== ETL_TEMP_MIME_TYPE) {
    return { spreadsheet: null, exists: true };
  }
  try {
    const spreadsheet = SpreadsheetApp.openById(fileId);
    if (!spreadsheet.getSheetByName(CONFIG.NOME_FOGLIO_ORIGINE)) {
      return { spreadsheet: null, exists: true };
    }
    return { spreadsheet: spreadsheet, exists: true };
  } catch (error) {
    console.warn('La cache ETL BG2026 non è disponibile e verrà ricreata: ' + error);
    return { spreadsheet: null, exists: true };
  }
}

function cleanupOldBg2026TempFiles() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);

  try {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    const baseQuery = "name = '" + ETL_TEMP_FILE_NAME
      + "' and mimeType = '" + ETL_TEMP_MIME_TYPE + "'";
    const currentTempFileId = PropertiesService.getScriptProperties()
      .getProperty(ETL_TEMP_FILE_ID_PROPERTY) || '';
    const searches = [
      { trashed: true, timestampField: 'trashedTime' },
      { trashed: false, timestampField: 'createdTime' }
    ];
    let deletedCount = 0;

    searches.forEach(function (search) {
      let pageToken;
      do {
        const response = Drive.Files.list({
          q: baseQuery + ' and trashed = ' + search.trashed,
          fields: 'nextPageToken,files(id,createdTime,trashedTime,appProperties)',
          pageSize: 1000,
          pageToken: pageToken
        });
        const files = response.files || [];
        files.forEach(function (file) {
          if (file.id === currentTempFileId) return;

          const appProperties = file.appProperties || {};
          const hasOtherMarker = Object.keys(appProperties).length > 0
            && appProperties[ETL_TEMP_MARKER_KEY] !== ETL_TEMP_MARKER_VALUE;
          const timestamp = file[search.timestampField]
            && Date.parse(file[search.timestampField]);
          if (!hasOtherMarker && timestamp && timestamp < cutoff) {
            Drive.Files.delete(file.id);
            deletedCount++;
          }
        });
        pageToken = response.nextPageToken;
      } while (pageToken);
    });

    return deletedCount;
  } finally {
    lock.releaseLock();
  }
}
