const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { runInNewContext } = require('node:vm')
const { test } = require('node:test')

const scripts = [
  readFileSync(join(__dirname, 'Auth.js'), 'utf8'),
  readFileSync(join(__dirname, 'API.js'), 'utf8')
].join('\n')

function createContext(rolePreset, overrides = {}) {
  const context = {}
  runInNewContext(scripts, context)
  const permissions = context.resolveAuthPermissions_(rolePreset, overrides)
  const rows = [[
    'membershipId', 'userId', 'entityId', 'rolePreset', 'permissionsJson', 'updatedAt'
  ], [
    'membership-1', 'user-1', 'entity-1', rolePreset, JSON.stringify(permissions), new Date().toISOString()
  ]]
  const memberships = {
    getLastRow: () => rows.length,
    getRange: (row, column, rowCount, columnCount) => ({
      getValues: () => Array.from({ length: rowCount }, (_, rowOffset) => (
        Array.from({ length: columnCount }, (_, columnOffset) => (
          rows[row + rowOffset - 1]?.[column + columnOffset - 1] ?? ''
        ))
      ))
    })
  }
  context.ensureAuthSheets_ = () => ({ memberships })
  return context
}

test('il preset self-service non autorizza la lettura delle paghe aziendali', () => {
  const context = createContext('employee_self_service')
  const session = { user: { userId: 'user-1' } }

  assert.equal(
    context.requirePermission(session, 'entity-1', 'payroll.read_self').permissions['payroll.read_self'],
    true,
  )
  assert.throws(
    () => context.requirePermission(session, 'entity-1', 'payroll.read_all'),
    /permessi necessari/,
  )
})

test('gli override granulari concedono e revocano singoli permessi', () => {
  const context = createContext('viewer', {
    'ledger.write': true,
    'reports.read': false,
  })

  const membership = context.requirePermission(
    { user: { userId: 'user-1' } },
    'entity-1',
    'ledger.write',
  )
  assert.equal(membership.permissions['ledger.write'], true)
  assert.throws(
    () => context.requirePermission(
      { user: { userId: 'user-1' } },
      'entity-1',
      'reports.read',
    ),
    /permessi necessari/,
  )
})

test('il preset finanziario non concede accesso alle paghe', () => {
  const context = createContext('finance_manager')
  const session = { user: { userId: 'user-1' } }

  assert.equal(context.requirePermission(session, 'entity-1', 'ledger.write').rolePreset, 'finance_manager')
  assert.throws(
    () => context.requirePermission(session, 'entity-1', 'payroll.read_all'),
    /permessi necessari/,
  )
})

test('il dispatcher autorizza ogni scrittura contabile con il permesso della sua azione', () => {
  const context = createContext('viewer', { 'ledger.delete': true })
  const checked = []
  context.requireSession_ = () => ({ user: { userId: 'user-1', legacyOwner: false } })
  context.getEntityRecordBySpreadsheetId_ = () => ({ id: 'entity-1' })
  context.getEntityMembership_ = () => ({
    permissions: { 'ledger.delete': true }
  })
  context.requirePermission = (_session, entityId, permissionKey) => {
    checked.push([entityId, permissionKey])
    return true
  }

  context.authorizeApiAction_({
    action: 'deleteTransaction',
    token: 'session-token',
    spreadsheetId: 'movement-sheet'
  })
  assert.equal(JSON.stringify(checked), '[["entity-1","ledger.delete"]]')
})

test('il profilo aziendale è negato all’utente con solo self-service paghe', () => {
  const context = createContext('employee_self_service')
  context.requireSession_ = () => ({ user: { userId: 'user-1', legacyOwner: false } })
  context.getEntityRecordBySpreadsheetId_ = () => ({ id: 'entity-1' })
  context.getEntityMembership_ = () => ({
    permissions: context.resolveAuthPermissions_('employee_self_service', {})
  })
  context.requirePermission = (_session, _entityId, permissionKey) => {
    throw new Error('denied: ' + permissionKey)
  }

  assert.throws(
    () => context.authorizeApiAction_({
      action: 'getCompanyProfile',
      token: 'session-token',
      spreadsheetId: 'movement-sheet'
    }),
    /permessi necessari/,
  )
})

test('la lettura cedolini consente payroll.read_self ma non richiede payroll.read_all', () => {
  const context = createContext('employee_self_service')
  const checked = []
  context.requireSession_ = () => ({ user: { userId: 'user-1', legacyOwner: false } })
  context.getEntityRecordBySpreadsheetId_ = () => ({ id: 'entity-1' })
  context.getEntityMembership_ = () => ({
    permissions: context.resolveAuthPermissions_('employee_self_service', {})
  })
  context.requirePermission = (_session, entityId, permissionKey) => {
    checked.push([entityId, permissionKey])
    return true
  }

  context.authorizeApiAction_({
    action: 'getPayslips',
    token: 'session-token',
    spreadsheetId: 'movement-sheet'
  })
  assert.equal(JSON.stringify(checked), '[["entity-1","payroll.read_self"]]')
})

test('il reset password rifiuta credenziali deboli e non enumera identificativi assenti', () => {
  const context = createContext('owner')
  context.findAuthUserByIdentifier_ = () => null
  context.importLegacyAuthUser_ = () => null

  assert.equal(typeof context.authorizePasswordReset_, 'function')
  assert.throws(() => context.validateNewPassword_('passwordpassword'), /almeno tre/)
  assert.doesNotThrow(() => context.validateNewPassword_('PasswordForte2026!'))
  assert.equal(context.requestPasswordReset({ identifier: 'inesistente@example.it' }).requested, true)
  assert.match(
    context.requestPasswordReset({ identifier: 'inesistente@example.it' }).message,
    /Se l’account esiste/,
  )
})
