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
  const movedIds = []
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
    trashed: false,
    parents: ['year-folder']
  }
  files.set(source.id, source)
  files.set('year-folder', {
    id: 'year-folder',
    name: '2026',
    mimeType: 'application/vnd.google-apps.folder',
    parents: ['bilancio-folder'],
    trashed: false
  })
  files.set('bilancio-folder', {
    id: 'bilancio-folder',
    name: 'fascicoli di bilancio',
    mimeType: 'application/vnd.google-apps.folder',
    parents: ['root-folder'],
    trashed: false
  })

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
            parents: metadata.parents,
            appProperties: metadata.appProperties
          })
          files.get(id).spreadsheet = {
            getSheetByName: (name) => name === 'pd' && !tempSheetMissing ? sourceSheet : null
          }
          return { id }
        },
        remove: (id) => {
          deletedIds.push(id)
          files.delete(id)
        },
        update: (resource, id, mediaData, options) => {
          movedIds.push(id)
          const file = files.get(id)
          if (file) file.parents = [options.addParents]
          return file || { id, parents: [options.addParents] }
        },
        create: (metadata) => {
          const id = 'temp-folder'
          files.set(id, Object.assign({ id, trashed: false }, metadata))
          return files.get(id)
        },
        list: (params) => {
          if (params.q.includes('Temporanei ETL BG2026')) {
            const folder = Array.from(files.values()).find((file) =>
              file.name === 'Temporanei ETL BG2026'
              && file.parents.includes('bilancio-folder')
            )
            return { files: folder ? [{ id: folder.id }] : [] }
          }
          return { files: [] }
        }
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
    movedIds,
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
  assert.equal(fixture.files.get('temp-1').parents[0], 'temp-folder')
  assert.equal(fixture.files.get('temp-folder').parents[0], 'bilancio-folder')
  assert.deepEqual(fixture.deletedIds, [])
  assert.deepEqual(fixture.destinationRows, [['a', 'b'], ['c', 'd']])
  assert.equal(fixture.properties.ETL_BG2026_TEMP_FILE_ID, 'temp-1')
})

test('moves the current cached conversion into the dedicated folder on an unchanged run', () => {
  const fixture = createFixture()
  fixture.context.aggiornaDatiDaExcel()
  fixture.files.get('temp-1').parents = ['year-folder']

  assert.equal(fixture.context.aggiornaDatiDaExcel(), false)
  assert.equal(fixture.files.get('temp-1').parents[0], 'temp-folder')
  assert.deepEqual(fixture.movedIds, ['temp-1'])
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

test('permanently deletes old temporary sheets in Drive and trash but preserves active and unrelated files', () => {
  const fixture = createFixture()
  fixture.properties.ETL_BG2026_TEMP_FILE_ID = 'current-temp'
  const oldTrashed = {
    id: 'old-trashed-temp',
    trashedTime: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(),
    appProperties: { managedBy: 'BG2026_ETL' }
  }
  const recentTrashed = {
    id: 'recent-trashed-temp',
    trashedTime: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    appProperties: { managedBy: 'BG2026_ETL' }
  }
  const unrelatedTrashed = {
    id: 'unrelated-trashed',
    trashedTime: new Date(Date.now() - 30 * 60 * 60 * 1000).toISOString(),
    appProperties: { managedBy: 'another-tool' }
  }
  const oldActive = {
    id: 'old-active-temp',
    createdTime: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(),
    appProperties: { managedBy: 'BG2026_ETL' }
  }
  const recentActive = {
    id: 'recent-active-temp',
    createdTime: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    appProperties: { managedBy: 'BG2026_ETL' }
  }
  const currentActive = {
    id: 'current-temp',
    createdTime: new Date(Date.now() - 30 * 60 * 60 * 1000).toISOString(),
    appProperties: { managedBy: 'BG2026_ETL' }
  }
  const unrelatedActive = {
    id: 'unrelated-active',
    createdTime: new Date(Date.now() - 30 * 60 * 60 * 1000).toISOString(),
    appProperties: { managedBy: 'another-tool' }
  }
  const originalList = fixture.context.Drive.Files.list
  const queries = []
  fixture.context.Drive.Files.list = (params) => {
    if (params.q.includes('Temporanei ETL BG2026')) return originalList(params)
    queries.push(params.q)
    return {
      files: params.q.endsWith('trashed = true')
        ? [oldTrashed, recentTrashed, unrelatedTrashed]
        : [oldActive, recentActive, currentActive, unrelatedActive]
    }
  }

  assert.equal(fixture.context.cleanupOldBg2026TempFiles(), 2)
  assert.deepEqual(fixture.deletedIds, ['old-trashed-temp', 'old-active-temp'])
  assert.deepEqual(fixture.movedIds, ['recent-active-temp', 'current-temp'])
  assert.equal(queries.length, 2)
  assert.ok(queries.every((query) => query.includes("name = 'Temp_Bilancio_Convertito'")))
  assert.ok(queries.every((query) => query.includes("mimeType = 'application/vnd.google-apps.spreadsheet'")))
})
