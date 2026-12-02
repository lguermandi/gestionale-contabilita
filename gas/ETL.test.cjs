const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { runInNewContext } = require('node:vm')
const { test } = require('node:test')

const etlScript = readFileSync(join(__dirname, 'ETL.js'), 'utf8')

function createFixture(options = {}) {
  const properties = {}
  const files = new Map()
  const deletedIds = []
  let copyCount = 0
  let tempSheetMissing = Boolean(options.tempSheetMissing)
  let destinationRows = []

  const source = {
    id: 'source-id',
    name: 'BG2026.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    modifiedTime: '2026-01-01T00:00:00.000Z',
    md5Checksum: 'checksum-1',
    size: '123',
    trashed: false
  }
  files.set(source.id, source)

  const sourceSheet = {
    getLastRow: () => 3,
    getRange: () => ({ getValues: () => [['a', 'b'], ['c', 'd']] })
  }

  const context = {
    CONFIG: {
      ID_FILE_EXCEL_OPERATIVO: source.id,
      NOME_FOGLIO_ORIGINE: 'pd',
      NOME_FOGLIO_DESTINAZIONE: '2026'
    },
    LockService: {
      getScriptLock: () => ({ waitLock() {}, releaseLock() {} })
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key) => properties[key] || null,
        setProperties: (values) => Object.assign(properties, values)
      })
    },
    Drive: {
      Files: {
        get: (id) => {
          if (!files.has(id)) throw new Error('File not found: ' + id)
          return files.get(id)
        },
        copy: (metadata, sourceId) => {
          assert.equal(sourceId, source.id)
          copyCount++
          const id = 'temp-' + copyCount
          files.set(id, {
            id,
            name: metadata.name,
            mimeType: metadata.mimeType,
            trashed: false,
            appProperties: metadata.appProperties
          })
          files.get(id).spreadsheet = {
            getSheetByName: (name) => name === 'pd' && !tempSheetMissing ? sourceSheet : null
          }
          return { id }
        },
        delete: (id) => {
          deletedIds.push(id)
          files.delete(id)
        },
        list: () => ({ files: [] })
      }
    },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getSheetByName: () => ({
          clearContents() {
            destinationRows = []
          },
          getRange: () => ({
            setValues(values) {
              destinationRows = values
            }
          })
        }),
        insertSheet: () => {
          throw new Error('Unexpected destination sheet creation')
        }
      }),
      openById: (id) => files.get(id).spreadsheet,
      flush() {}
    },
    console: { warn() {}, error() {} },
    Date,
    JSON,
    Boolean
  }
  runInNewContext(etlScript, context)

  return {
    context,
    properties,
    files,
    deletedIds,
    get copyCount() { return copyCount },
    get destinationRows() { return destinationRows },
    changeSource() {
      source.modifiedTime = '2026-01-02T00:00:00.000Z'
      source.md5Checksum = 'checksum-2'
    },
    setTempSheetMissing(value) {
      tempSheetMissing = value
    },
    corruptCachedFile(id) {
      files.get(id).mimeType = 'text/plain'
    }
  }
}

test('skips unchanged source and keeps the existing converted file', () => {
  const fixture = createFixture()

  assert.equal(fixture.context.aggiornaDatiDaExcel(), true)
  assert.equal(fixture.context.aggiornaDatiDaExcel(), false)
  assert.equal(fixture.copyCount, 1)
  assert.deepEqual(fixture.deletedIds, [])
  assert.deepEqual(fixture.destinationRows, [['a', 'b'], ['c', 'd']])
  assert.equal(fixture.properties.ETL_BG2026_TEMP_FILE_ID, 'temp-1')
})

test('replaces the cached conversion when the source changes or force is requested', () => {
  const fixture = createFixture()
  fixture.context.aggiornaDatiDaExcel()
  fixture.changeSource()
  assert.equal(fixture.context.aggiornaDatiDaExcel(), true)
  assert.equal(fixture.properties.ETL_BG2026_TEMP_FILE_ID, 'temp-2')
  assert.deepEqual(fixture.deletedIds, ['temp-1'])

  assert.equal(fixture.context.aggiornaDatiDaExcel({ force: true }), true)
  assert.equal(fixture.copyCount, 3)
  assert.equal(fixture.properties.ETL_BG2026_TEMP_FILE_ID, 'temp-3')
  assert.deepEqual(fixture.deletedIds, ['temp-1', 'temp-2'])
})

test('recreates a cached file that is no longer a Google spreadsheet', () => {
  const fixture = createFixture()
  fixture.context.aggiornaDatiDaExcel()
  fixture.corruptCachedFile('temp-1')

  assert.equal(fixture.context.aggiornaDatiDaExcel(), true)
  assert.equal(fixture.copyCount, 2)
  assert.equal(fixture.properties.ETL_BG2026_TEMP_FILE_ID, 'temp-2')
  assert.deepEqual(fixture.deletedIds, ['temp-1'])
})

test('removes a failed conversion and does not advance the successful-import fingerprint', () => {
  const fixture = createFixture({ tempSheetMissing: true })

  assert.throws(() => fixture.context.aggiornaDatiDaExcel(), /foglio 'pd'/)
  assert.deepEqual(fixture.deletedIds, ['temp-1'])
  assert.equal(fixture.properties.ETL_BG2026_TEMP_FILE_ID, undefined)
  assert.equal(fixture.properties.ETL_BG2026_SOURCE_FINGERPRINT, undefined)
})

test('permanently deletes old dedicated temporary sheets and ignores unrelated files', () => {
  const fixture = createFixture()
  const old = {
    id: 'old-temp',
    trashedTime: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString()
  }
  const recent = {
    id: 'recent-temp',
    trashedTime: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()
  }
  const unrelated = {
    id: 'unrelated',
    trashedTime: new Date(Date.now() - 30 * 60 * 60 * 1000).toISOString(),
    appProperties: { managedBy: 'another-tool' }
  }
  let query
  fixture.context.Drive.Files.list = (params) => {
    query = params.q
    return { files: [old, recent, unrelated] }
  }

  assert.equal(fixture.context.cleanupOldBg2026TempFiles(), 1)
  assert.deepEqual(fixture.deletedIds, ['old-temp'])
  assert.match(query, /name = 'Temp_Bilancio_Convertito'/)
  assert.match(query, /mimeType = 'application\/vnd\.google-apps\.spreadsheet'/)
})
