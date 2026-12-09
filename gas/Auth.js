const AUTH_USERNAME_PROPERTY = 'APP_USERNAME';
const AUTH_SALT_PROPERTY = 'APP_PASSWORD_SALT';
const AUTH_HASH_PROPERTY = 'APP_PASSWORD_HASH';
const AUTH_SETUP_USERNAME_PROPERTY = 'APP_SETUP_USERNAME';
const AUTH_SETUP_PASSWORD_PROPERTY = 'APP_SETUP_PASSWORD';
const AUTH_USER_PREFIX = 'APP_USER_';
const AUTH_HASH_ITERATIONS = 60000;
const AUTH_SESSION_SECONDS = 30 * 24 * 60 * 60;
const AUTH_SESSION_PREFIX = 'auth_';
const AUTH_SESSION_REFRESH_THRESHOLD_SECONDS = 7 * 24 * 60 * 60;
const AUTH_ATTEMPT_SECONDS = 900;
const AUTH_LOCKOUT_ATTEMPTS_ = 5;
const AUTH_LOCKOUT_MILLISECONDS_ = 15 * 60 * 1000;
const AUTH_USER_SHEET_ = 'Utenti';
const AUTH_MEMBERSHIP_SHEET_ = 'Utenti_Permessi';
const AUTH_RESET_SHEET_ = 'Reset_Password_Tokens';
const AUTH_USER_HEADERS_ = [
  'userId', 'email', 'username', 'fullName', 'taxCode', 'passwordHash', 'salt',
  'iterations', 'status', 'failedAttempts', 'lockedUntil', 'lastLoginAt', 'createdAt',
  'legacyPasswordHash', 'legacySalt', 'workspaceJson', 'legacyOwner', 'legacyUserKey'
];
const AUTH_MEMBERSHIP_HEADERS_ = [
  'membershipId', 'userId', 'entityId', 'rolePreset', 'permissionsJson', 'updatedAt'
];
const AUTH_RESET_HEADERS_ = ['tokenHash', 'userId', 'expiresAt', 'usedAt', 'createdAt'];
const AUTH_PERMISSION_KEYS_ = [
  'dashboard.view',
  'ledger.read', 'ledger.write', 'ledger.delete', 'ledger.lock_close',
  'reports.read', 'reports.export',
  'invoicing.read', 'invoicing.write', 'invoicing.issue_delete',
  'quotes.read', 'quotes.write',
  'expenses.read', 'expenses.write',
  'payroll.read_all', 'payroll.write', 'payroll.read_self',
  'tax.read', 'tax.write',
  'analysis.read',
  'settings.entity_write', 'settings.users_manage'
];
const AUTH_ROLE_PERMISSIONS_ = {
  owner: AUTH_PERMISSION_KEYS_,
  president_admin: AUTH_PERMISSION_KEYS_.filter(permission => permission !== 'payroll.read_self'),
  finance_manager: [
    'dashboard.view', 'ledger.read', 'ledger.write', 'ledger.delete', 'ledger.lock_close',
    'reports.read', 'reports.export', 'invoicing.read', 'invoicing.write',
    'invoicing.issue_delete', 'tax.read', 'tax.write', 'analysis.read'
  ],
  payroll_operator: ['payroll.read_all', 'payroll.write'],
  employee_self_service: ['payroll.read_self'],
  viewer: ['dashboard.view', 'reports.read']
};
const AUTH_PERMISSION_DENIED_ = 'Non disponi dei permessi necessari per questa operazione.';

function login(identifier, password) {
  const normalizedUsername = String(identifier || '').trim();
  const normalizedPassword = String(password || '');
  if (normalizedUsername.length > 128 || normalizedPassword.length > 128) {
    throw new Error('Credenziali non valide.');
  }

  ensureAuthSheets_();
  const attemptKey = 'login_attempts_' + sha256Hex_(normalizedUsername.toLowerCase());
  const cache = CacheService.getScriptCache();
  const attempts = Number(cache.get(attemptKey) || 0);
  if (attempts >= AUTH_LOCKOUT_ATTEMPTS_) {
    throw new Error('Troppi tentativi. Riprova tra 15 minuti.');
  }

  const user = findAuthUserByIdentifier_(normalizedUsername) || importLegacyAuthUser_(normalizedUsername);
  const now = Date.now();
  if (user && Number(user.lockedUntil || 0) > now) {
    throw new Error('Account temporaneamente bloccato. Riprova tra 15 minuti.');
  }
  const active = Boolean(user && user.status === 'active');
  let passwordMatches = false;
  if (active) {
    passwordMatches = verifyAuthPassword_(user, normalizedPassword);
  } else {
    derivePasswordHashV2_(normalizedPassword, 'invalid-user-salt', AUTH_HASH_ITERATIONS);
  }
  if (!passwordMatches) {
    const failedAttempts = user ? Number(user.failedAttempts || 0) + 1 : attempts + 1;
    if (user) {
      user.failedAttempts = failedAttempts;
      if (failedAttempts >= AUTH_LOCKOUT_ATTEMPTS_) {
        user.lockedUntil = now + AUTH_LOCKOUT_MILLISECONDS_;
      }
      saveAuthUser_(user);
    }
    cache.put(attemptKey, String(failedAttempts), AUTH_ATTEMPT_SECONDS);
    throw new Error(failedAttempts >= AUTH_LOCKOUT_ATTEMPTS_
      ? 'Troppi tentativi. Riprova tra 15 minuti.'
      : 'Credenziali non valide.');
  }

  if (user.legacyPasswordHash) {
    user.salt = randomAuthSalt_();
    user.passwordHash = derivePasswordHashV2_(normalizedPassword, user.salt, AUTH_HASH_ITERATIONS);
    user.iterations = AUTH_HASH_ITERATIONS;
    user.legacyPasswordHash = '';
    user.legacySalt = '';
  }
  user.failedAttempts = 0;
  user.lockedUntil = '';
  user.lastLoginAt = new Date(now).toISOString();
  saveAuthUser_(user);
  cache.remove(attemptKey);
  const token = Utilities.getUuid() + Utilities.getUuid();
  const expiresAt = now + AUTH_SESSION_SECONDS * 1000;
  const properties = PropertiesService.getScriptProperties();
  removeExpiredSessions_(properties);
  properties.setProperty(AUTH_SESSION_PREFIX + token, JSON.stringify({
    expiresAt: expiresAt,
    userId: user.userId,
    userKey: user.userKey || ''
  }));
  return {
    token: token,
    expiresIn: AUTH_SESSION_SECONDS,
    setupRequired: !user.workspaceReady,
    user: publicAuthUser_(user)
  };
}

function logout(token) {
  if (typeof token === 'string' && /^[0-9a-f-]{72}$/i.test(token)) {
    PropertiesService.getScriptProperties().deleteProperty(AUTH_SESSION_PREFIX + token);
  }
}

function configureCredentials_() {
  const properties = PropertiesService.getScriptProperties();
  const username = String(properties.getProperty(AUTH_SETUP_USERNAME_PROPERTY) || '').trim();
  const password = String(properties.getProperty(AUTH_SETUP_PASSWORD_PROPERTY) || '');

  if (username.length < 3 || username.length > 128 || password.length < 12 || password.length > 128) {
    throw new Error('Imposta un nome utente da 3 a 128 caratteri e una password da 12 a 128 caratteri.');
  }

  const userKey = userPropertyKey_(username);
  const existingUser = getUserRecord_(properties, username);
  const record = existingUser || { username: username };
  record.username = username;
  record.salt = Utilities.getUuid() + Utilities.getUuid();
  record.hash = derivePasswordHash_(password, record.salt);

  properties.setProperty(userKey, JSON.stringify(record));
  properties.deleteProperty(AUTH_SETUP_USERNAME_PROPERTY);
  properties.deleteProperty(AUTH_SETUP_PASSWORD_PROPERTY);
  if (properties.getProperty('ENTITY_INDEX_SPREADSHEET_ID')) {
    const migratedUser = findAuthUserByIdentifier_(username);
    if (migratedUser) {
      migratedUser.salt = randomAuthSalt_();
      migratedUser.passwordHash = derivePasswordHashV2_(password, migratedUser.salt, AUTH_HASH_ITERATIONS);
      migratedUser.iterations = AUTH_HASH_ITERATIONS;
      migratedUser.legacyPasswordHash = '';
      migratedUser.legacySalt = '';
      migratedUser.failedAttempts = 0;
      migratedUser.lockedUntil = '';
      saveAuthUser_(migratedUser);
      invalidateUserSessions_(migratedUser);
    }
  }
}

function requireSession_(token) {
  if (typeof token !== 'string' || !/^[0-9a-f-]{72}$/i.test(token)) {
    throw new Error('SESSION_EXPIRED');
  }
  const properties = PropertiesService.getScriptProperties();
  const sessionKey = AUTH_SESSION_PREFIX + token;
  const rawSession = properties.getProperty(sessionKey);
  let session;
  try {
    session = JSON.parse(rawSession || 'null');
  } catch (error) {
    session = null;
  }

  if (typeof session === 'number') {
    const username = String(properties.getProperty(AUTH_USERNAME_PROPERTY) || '').trim();
    const user = getUserRecord_(properties, username);
    if (user) {
      session = { expiresAt: session, userKey: userPropertyKey_(username) };
      properties.setProperty(sessionKey, JSON.stringify(session));
    }
  }

  const expiresAt = Number(session && session.expiresAt);
  const now = Date.now();
  if (!Number.isFinite(expiresAt) || expiresAt <= now || (!session.userKey && !session.userId)) {
    properties.deleteProperty(sessionKey);
    throw new Error('SESSION_EXPIRED');
  }

  let user;
  if (session.userId) {
    user = findAuthUserById_(session.userId);
  } else {
    const rawUser = properties.getProperty(session.userKey);
    try {
      user = JSON.parse(rawUser || 'null');
    } catch (error) {
      user = null;
    }
    if (user && user.username) {
      const imported = findAuthUserByIdentifier_(user.username) || importLegacyAuthUser_(user.username);
      if (imported) {
        user = imported;
        session.userId = imported.userId;
        properties.setProperty(sessionKey, JSON.stringify(session));
      }
    }
  }
  if (!user || user.status !== 'active') {
    properties.deleteProperty(sessionKey);
    throw new Error('SESSION_EXPIRED');
  }

  if (expiresAt - now <= AUTH_SESSION_REFRESH_THRESHOLD_SECONDS * 1000) {
    session.expiresAt = now + AUTH_SESSION_SECONDS * 1000;
    properties.setProperty(sessionKey, JSON.stringify(session));
  }
  return { userKey: session.userKey || user.userKey || '', userId: user.userId, user: user, token: token };
}

function saveSessionUser_(session) {
  saveAuthUser_(session.user);
  if (session.userKey && session.user.username && session.user.salt && session.user.hash) {
    PropertiesService.getScriptProperties().setProperty(session.userKey, JSON.stringify(session.user));
  }
}

function getUserRecord_(properties, username) {
  if (!username) return null;
  const key = userPropertyKey_(username);
  const savedUser = properties.getProperty(key);
  if (savedUser) {
    try {
      return JSON.parse(savedUser);
    } catch (error) {
      throw new Error('Configurazione dell’account non valida. Contatta l’amministratore.');
    }
  }

  if (username !== String(properties.getProperty(AUTH_USERNAME_PROPERTY) || '').trim()) {
    return null;
  }
  const salt = properties.getProperty(AUTH_SALT_PROPERTY);
  const hash = properties.getProperty(AUTH_HASH_PROPERTY);
  if (!salt || !hash) return null;

  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const user = {
    username: username,
    salt: salt,
    hash: hash,
    spreadsheetId: spreadsheet ? spreadsheet.getId() : '',
    workspaceReady: Boolean(spreadsheet)
  };
  properties.setProperty(key, JSON.stringify(user));
  return user;
}

function userPropertyKey_(username) {
  return AUTH_USER_PREFIX + sha256Hex_(username);
}

function removeExpiredSessions_(properties) {
  const now = Date.now();
  const allProperties = properties.getProperties();
  Object.keys(allProperties).forEach(key => {
    if (key.indexOf(AUTH_SESSION_PREFIX) !== 0) return;
    let expiresAt;
    try {
      const session = JSON.parse(allProperties[key]);
      expiresAt = typeof session === 'number' ? session : Number(session && session.expiresAt);
    } catch (error) {
      expiresAt = Number(allProperties[key]);
    }
    if (!Number.isFinite(expiresAt) || expiresAt <= now) {
      properties.deleteProperty(key);
    }
  });
}

function derivePasswordHash_(password, salt) {
  const key = Utilities.newBlob(password).getBytes();
  const block = Utilities.newBlob(salt).getBytes().concat([0, 0, 0, 1]);
  let current = Utilities.computeHmacSha256Signature(block, key);
  const result = current.slice();

  for (let iteration = 1; iteration < AUTH_HASH_ITERATIONS; iteration += 1) {
    current = Utilities.computeHmacSha256Signature(current, key);
    for (let index = 0; index < result.length; index += 1) {
      result[index] ^= current[index];
    }
  }

  return result.map(byte => (byte & 0xff).toString(16).padStart(2, '0')).join('');
}

function constantTimeEquals_(left, right) {
  if (left.length !== right.length) {
    return false;
  }
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

function sha256Hex_(value) {
  return Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    value,
    Utilities.Charset.UTF_8
  ).map(byte => (byte & 0xff).toString(16).padStart(2, '0')).join('');
}

function ensureAuthSheets_() {
  const system = getOrCreateEntitySystem_();
  const spreadsheet = system.indexSpreadsheet;
  const users = ensureAuthSheet_(spreadsheet, AUTH_USER_SHEET_, AUTH_USER_HEADERS_);
  const memberships = ensureAuthSheet_(spreadsheet, AUTH_MEMBERSHIP_SHEET_, AUTH_MEMBERSHIP_HEADERS_);
  const resetTokens = ensureAuthSheet_(spreadsheet, AUTH_RESET_SHEET_, AUTH_RESET_HEADERS_);
  return { users: users, memberships: memberships, resetTokens: resetTokens };
}

function ensureAuthSheet_(spreadsheet, name, headers) {
  let sheet = spreadsheet.getSheetByName(name);
  if (!sheet) sheet = spreadsheet.insertSheet(name);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    return sheet;
  }
  const existingColumnCount = sheet.getLastColumn();
  const existingHeaders = sheet.getRange(1, 1, 1, Math.min(existingColumnCount, headers.length)).getValues()[0];
  if (existingColumnCount > headers.length
    || !existingHeaders.every((header, index) => header === headers[index])) {
    throw new Error('Intestazioni non valide nel foglio ' + name + '.');
  }
  if (existingColumnCount < headers.length) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  }
  return sheet;
}

function findAuthUserByIdentifier_(identifier) {
  const normalized = String(identifier || '').trim().toLowerCase();
  if (!normalized) return null;
  const users = ensureAuthSheets_().users;
  if (users.getLastRow() < 2) return null;
  const rows = users.getRange(2, 1, users.getLastRow() - 1, AUTH_USER_HEADERS_.length).getValues();
  for (let index = 0; index < rows.length; index += 1) {
    const username = String(rows[index][2] || '').trim().toLowerCase();
    const email = String(rows[index][1] || '').trim().toLowerCase();
    if (username === normalized || email === normalized) return authUserFromRow_(rows[index], index + 2);
  }
  return null;
}

function findAuthUserById_(userId) {
  const users = ensureAuthSheets_().users;
  if (users.getLastRow() < 2) return null;
  const rows = users.getRange(2, 1, users.getLastRow() - 1, AUTH_USER_HEADERS_.length).getValues();
  for (let index = 0; index < rows.length; index += 1) {
    if (String(rows[index][0]) === String(userId)) return authUserFromRow_(rows[index], index + 2);
  }
  return null;
}

function authUserFromRow_(row, rowNumber) {
  let workspace = {};
  try {
    workspace = JSON.parse(String(row[15] || '{}'));
  } catch (error) {
    throw new Error('Dati di configurazione account non validi.');
  }
  return Object.assign({}, workspace, {
    userId: String(row[0] || ''),
    email: String(row[1] || ''),
    username: String(row[2] || ''),
    fullName: String(row[3] || ''),
    taxCode: normalizeTaxCode_(row[4]),
    passwordHash: String(row[5] || ''),
    salt: String(row[6] || ''),
    iterations: Number(row[7]) || AUTH_HASH_ITERATIONS,
    status: String(row[8] || 'active'),
    failedAttempts: Number(row[9]) || 0,
    lockedUntil: Number(row[10]) || 0,
    lastLoginAt: String(row[11] || ''),
    createdAt: String(row[12] || ''),
    legacyPasswordHash: String(row[13] || ''),
    legacySalt: String(row[14] || ''),
    legacyOwner: row[16] === true || String(row[16]).toLowerCase() === 'true',
    userKey: String(row[17] || ''),
    rowNumber: rowNumber
  });
}

function saveAuthUser_(user) {
  if (!user || !user.userId) throw new Error('Account non valido.');
  const sheet = ensureAuthSheets_().users;
  const workspace = {};
  [
    'spreadsheetId', 'workspaceReady', 'rootFolderId', 'setupRootFolderId',
    'accountingFolderId', 'invoicesFolderId', 'receiptsFolderId',
    'bankStatementsFolderId', 'documentsFolderId', 'expenseFolderId'
  ].forEach(key => {
    if (user[key] !== undefined) workspace[key] = user[key];
  });
  const row = [
    user.userId,
    String(user.email || ''),
    String(user.username || ''),
    String(user.fullName || ''),
    normalizeTaxCode_(user.taxCode),
    String(user.passwordHash || ''),
    String(user.salt || ''),
    Number(user.iterations) || AUTH_HASH_ITERATIONS,
    user.status === 'suspended' ? 'suspended' : 'active',
    Math.max(0, Number(user.failedAttempts) || 0),
    Number(user.lockedUntil) || '',
    String(user.lastLoginAt || ''),
    String(user.createdAt || ''),
    String(user.legacyPasswordHash || ''),
    String(user.legacySalt || ''),
    JSON.stringify(workspace),
    Boolean(user.legacyOwner),
    String(user.userKey || '')
  ];
  if (user.rowNumber) {
    sheet.getRange(user.rowNumber, 1, 1, row.length).setValues([row]);
  } else {
    sheet.appendRow(row);
    user.rowNumber = sheet.getLastRow();
  }
}

function importLegacyAuthUser_(identifier) {
  const legacy = findLegacyAuthRecord_(identifier);
  if (!legacy) return null;
  const users = ensureAuthSheets_().users;
  const normalized = legacy.username.toLowerCase();
  if (users.getLastRow() >= 2) {
    const rows = users.getRange(2, 1, users.getLastRow() - 1, AUTH_USER_HEADERS_.length).getValues();
    if (rows.some(row => String(row[2] || '').toLowerCase() === normalized)) {
      return findAuthUserByIdentifier_(legacy.username);
    }
  }
  const now = new Date().toISOString();
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(legacy.username) ? legacy.username : '';
  const user = {
    userId: Utilities.getUuid(),
    email: email,
    username: legacy.username,
    fullName: legacy.username,
    taxCode: '',
    passwordHash: '',
    salt: randomAuthSalt_(),
    iterations: AUTH_HASH_ITERATIONS,
    status: 'active',
    failedAttempts: 0,
    lockedUntil: 0,
    lastLoginAt: '',
    createdAt: now,
    legacyPasswordHash: legacy.hash,
    legacySalt: legacy.salt,
    legacyOwner: true,
    userKey: legacy.userKey,
    workspaceReady: Boolean(legacy.workspaceReady),
    spreadsheetId: legacy.spreadsheetId || '',
    rootFolderId: legacy.rootFolderId || '',
    setupRootFolderId: legacy.setupRootFolderId || '',
    accountingFolderId: legacy.accountingFolderId || '',
    invoicesFolderId: legacy.invoicesFolderId || '',
    receiptsFolderId: legacy.receiptsFolderId || '',
    bankStatementsFolderId: legacy.bankStatementsFolderId || '',
    documentsFolderId: legacy.documentsFolderId || '',
    expenseFolderId: legacy.expenseFolderId || ''
  };
  saveAuthUser_(user);
  return user;
}

function findLegacyAuthRecord_(identifier) {
  const normalized = String(identifier || '').trim().toLowerCase();
  const properties = PropertiesService.getScriptProperties();
  const legacyUsername = String(properties.getProperty(AUTH_USERNAME_PROPERTY) || '').trim();
  if (legacyUsername.toLowerCase() === normalized) {
    const record = getUserRecord_(properties, legacyUsername);
    if (record && record.hash && record.salt) {
      return Object.assign({}, record, { userKey: userPropertyKey_(legacyUsername) });
    }
  }
  const allProperties = properties.getProperties();
  const keys = Object.keys(allProperties).filter(key => key.indexOf(AUTH_USER_PREFIX) === 0);
  for (let index = 0; index < keys.length; index += 1) {
    let record;
    try {
      record = JSON.parse(allProperties[keys[index]]);
    } catch (error) {
      continue;
    }
    if (record && String(record.username || '').trim().toLowerCase() === normalized
      && record.hash && record.salt) {
      return Object.assign({}, record, { userKey: keys[index] });
    }
  }
  return null;
}

function verifyAuthPassword_(user, password) {
  if (user.passwordHash && user.salt) {
    const candidate = derivePasswordHashV2_(password, user.salt, user.iterations);
    if (constantTimeEquals_(candidate, user.passwordHash)) return true;
  }
  if (user.legacyPasswordHash && user.legacySalt) {
    const legacyCandidate = derivePasswordHash_(password, user.legacySalt);
    return constantTimeEquals_(legacyCandidate, user.legacyPasswordHash);
  }
  return false;
}

function derivePasswordHashV2_(password, salt, iterations) {
  const normalizedIterations = Math.max(60000, Math.min(200000, Number(iterations) || AUTH_HASH_ITERATIONS));
  const pepper = String(PropertiesService.getScriptProperties().getProperty('APP_AUTH_PEPPER') || '');
  const key = Utilities.newBlob(String(password) + pepper).getBytes();
  const block = Utilities.newBlob(String(salt)).getBytes().concat([0, 0, 0, 1]);
  let current = Utilities.computeHmacSha256Signature(block, key);
  const result = current.slice();
  for (let iteration = 1; iteration < normalizedIterations; iteration += 1) {
    current = Utilities.computeHmacSha256Signature(current, key);
    for (let index = 0; index < result.length; index += 1) result[index] ^= current[index];
  }
  return result.map(byte => (byte & 0xff).toString(16).padStart(2, '0')).join('');
}

function randomAuthSalt_() {
  return Utilities.getUuid() + Utilities.getUuid();
}

function publicAuthUser_(user) {
  return {
    userId: user.userId,
    username: user.username,
    fullName: user.fullName,
    email: user.email,
    taxCode: normalizeTaxCode_(user.taxCode)
  };
}

function normalizeTaxCode_(value) {
  const taxCode = String(value || '').replace(/\s/g, '').toUpperCase();
  if (!taxCode) return '';
  if (/^\d{11}$/.test(taxCode)
    || /^[A-Z]{6}[0-9LMNPQRSTUV]{2}[ABCDEHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/.test(taxCode)) {
    return taxCode;
  }
  return '';
}

function requirePermission(session, entityId, permissionKey) {
  if (!session || !session.user || !session.user.userId) throw new Error('SESSION_EXPIRED');
  const membership = getEntityMembership_(session.user.userId, entityId);
  if (!membership || membership.permissions[permissionKey] !== true) {
    throw new Error(AUTH_PERMISSION_DENIED_);
  }
  return membership;
}

function requireAnyEntityPermissionForEntity_(session, entityId, permissionKeys) {
  const membership = getEntityMembership_(session.user.userId, entityId);
  const permissionKey = membership && permissionKeys.find(key => membership.permissions[key] === true);
  if (!permissionKey) throw new Error(AUTH_PERMISSION_DENIED_);
  return requirePermission(session, entityId, permissionKey);
}

function getEntityMembership_(userId, entityId) {
  const sheets = ensureAuthSheets_();
  const sheet = sheets.memberships;
  if (sheet.getLastRow() >= 2) {
    const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, AUTH_MEMBERSHIP_HEADERS_.length).getValues();
    for (let index = 0; index < rows.length; index += 1) {
      if (String(rows[index][1]) !== String(userId) || String(rows[index][2]) !== String(entityId)) continue;
      let permissions = {};
      try {
        permissions = JSON.parse(String(rows[index][4] || '{}'));
      } catch (error) {
        throw new Error('Configurazione permessi non valida.');
      }
      return {
        membershipId: String(rows[index][0]),
        userId: String(rows[index][1]),
        entityId: String(rows[index][2]),
        rolePreset: String(rows[index][3]),
        permissions: resolveAuthPermissions_(String(rows[index][3]), permissions),
        rowNumber: index + 2
      };
    }
  }
  const user = findAuthUserById_(userId);
  if (!user || !user.legacyOwner) return null;
  return saveEntityMembership_(userId, entityId, 'owner', {});
}

function saveEntityMembership_(userId, entityId, rolePreset, customOverrides) {
  if (!Object.prototype.hasOwnProperty.call(AUTH_ROLE_PERMISSIONS_, rolePreset)) {
    throw new Error('Preset di ruolo non valido.');
  }
  const sheets = ensureAuthSheets_();
  const permissions = resolveAuthPermissions_(rolePreset, customOverrides);
  const sheet = sheets.memberships;
  const membership = {
    membershipId: Utilities.getUuid(),
    userId: String(userId),
    entityId: String(entityId),
    rolePreset: rolePreset,
    permissions: permissions,
    rowNumber: 0
  };
  if (sheet.getLastRow() >= 2) {
    const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, AUTH_MEMBERSHIP_HEADERS_.length).getValues();
    const existingIndex = rows.findIndex(row => String(row[1]) === String(userId)
      && String(row[2]) === String(entityId));
    if (existingIndex >= 0) {
      membership.membershipId = String(rows[existingIndex][0]);
      membership.rowNumber = existingIndex + 2;
    }
  }
  const row = [
    membership.membershipId,
    membership.userId,
    membership.entityId,
    membership.rolePreset,
    JSON.stringify(permissions),
    new Date().toISOString()
  ];
  if (membership.rowNumber) {
    sheet.getRange(membership.rowNumber, 1, 1, row.length).setValues([row]);
  } else {
    sheet.appendRow(row);
  }
  return membership;
}

function resolveAuthPermissions_(rolePreset, customOverrides) {
  const rolePermissions = AUTH_ROLE_PERMISSIONS_[rolePreset];
  if (!rolePermissions) throw new Error('Preset di ruolo non valido.');
  const permissions = {};
  AUTH_PERMISSION_KEYS_.forEach(permission => { permissions[permission] = false; });
  rolePermissions.forEach(permission => { permissions[permission] = true; });
  AUTH_PERMISSION_KEYS_.forEach(permission => {
    if (customOverrides && typeof customOverrides[permission] === 'boolean') {
      permissions[permission] = customOverrides[permission];
    }
  });
  return permissions;
}

function ensureLegacyOwnerMemberships_(session, entities) {
  if (!session || !session.user || !session.user.legacyOwner) return;
  entities.forEach(entity => {
    if (!getEntityMembership_(session.user.userId, entity.id)) {
      saveEntityMembership_(session.user.userId, entity.id, 'owner', {});
    }
  });
}

function requireAnyEntityPermission_(session, permissionKey) {
  const memberships = listEntityMembershipsForUser_(session.user.userId);
  if (session.user.legacyOwner && memberships.length === 0) return null;
  const membership = memberships.find(item => item.permissions[permissionKey] === true);
  if (membership) return membership;
  throw new Error(AUTH_PERMISSION_DENIED_);
}

function listEntityMembershipsForUser_(userId) {
  const sheet = ensureAuthSheets_().memberships;
  if (sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, AUTH_MEMBERSHIP_HEADERS_.length).getValues()
    .filter(row => String(row[1]) === String(userId))
    .map(row => {
      let storedPermissions = {};
      try {
        storedPermissions = JSON.parse(String(row[4] || '{}'));
      } catch (error) {
        throw new Error('Configurazione permessi non valida.');
      }
      return {
        membershipId: String(row[0]),
        userId: String(row[1]),
        entityId: String(row[2]),
        rolePreset: String(row[3]),
        permissions: resolveAuthPermissions_(String(row[3]), storedPermissions)
      };
    });
}

function requestPasswordReset(payload) {
  const neutral = {
    requested: true,
    message: 'Se l’account esiste ed è associato a un’email, riceverai le istruzioni per reimpostare la password.'
  };
  const identifier = String(payload && payload.identifier || '').trim();
  if (!identifier || identifier.length > 254) return neutral;
  const user = findAuthUserByIdentifier_(identifier) || importLegacyAuthUser_(identifier);
  if (!user || user.status !== 'active'
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email)) return neutral;

  const cache = CacheService.getScriptCache();
  const rateKey = 'password_reset_' + sha256Hex_(user.userId);
  const attempts = Number(cache.get(rateKey) || 0);
  if (attempts >= 3) return neutral;
  cache.put(rateKey, String(attempts + 1), AUTH_ATTEMPT_SECONDS);

  const configuredUrl = String(PropertiesService.getScriptProperties().getProperty('APP_RESET_PASSWORD_URL') || '').trim();
  const baseUrl = configuredUrl || ScriptApp.getService().getUrl();
  if (!baseUrl) return neutral;
  const token = Utilities.getUuid() + Utilities.getUuid();
  const tokenHash = sha256Hex_(token);
  const sheets = ensureAuthSheets_();
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const now = new Date();
    const nowIso = now.toISOString();
    if (sheets.resetTokens.getLastRow() >= 2) {
      const rows = sheets.resetTokens.getRange(
        2, 1, sheets.resetTokens.getLastRow() - 1, AUTH_RESET_HEADERS_.length
      ).getValues();
      rows.forEach((row, index) => {
        if (String(row[1]) === user.userId && !row[3]) {
          sheets.resetTokens.getRange(index + 2, 4).setValue(nowIso);
        }
      });
    }
    sheets.resetTokens.appendRow([
      tokenHash,
      user.userId,
      now.getTime() + 20 * 60 * 1000,
      '',
      nowIso
    ]);
  } finally {
    lock.releaseLock();
  }

  const separator = baseUrl.indexOf('?') >= 0 ? '&' : '?';
  const resetUrl = baseUrl + separator + 'resetToken=' + encodeURIComponent(token);
  try {
    MailApp.sendEmail({
      to: user.email,
      subject: 'Reimposta la password',
      body: 'Per reimpostare la password entro 20 minuti, apri questo link:\n\n' + resetUrl
        + '\n\nSe non hai richiesto la reimpostazione, ignora questo messaggio.'
    });
  } catch (error) {
    console.error('Invio email di reset non riuscito: ' + String(error && error.message || error));
  }
  return neutral;
}

function confirmPasswordReset(payload) {
  const token = String(payload && payload.token || '').trim();
  const newPassword = String(payload && payload.newPassword || '');
  if (!/^[0-9a-f-]{72}$/i.test(token)) throw new Error('Token di ripristino non valido o scaduto.');
  validateNewPassword_(newPassword);

  const sheets = ensureAuthSheets_();
  const tokenHash = sha256Hex_(token);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = sheets.resetTokens;
    if (sheet.getLastRow() < 2) throw new Error('Token di ripristino non valido o scaduto.');
    const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, AUTH_RESET_HEADERS_.length).getValues();
    const matches = [];
    rows.forEach((row, index) => {
      if (constantTimeEquals_(String(row[0] || ''), tokenHash)) matches.push({ row: row, rowNumber: index + 2 });
    });
    if (matches.length !== 1) throw new Error('Token di ripristino non valido o scaduto.');
    const entry = matches[0];
    if (entry.row[3] || Number(entry.row[2]) <= Date.now()) {
      throw new Error('Token di ripristino non valido o scaduto.');
    }
    const user = findAuthUserById_(entry.row[1]);
    if (!user || user.status !== 'active') throw new Error('Account non disponibile.');
    sheet.getRange(entry.rowNumber, 4).setValue(new Date().toISOString());
    user.salt = randomAuthSalt_();
    user.passwordHash = derivePasswordHashV2_(newPassword, user.salt, AUTH_HASH_ITERATIONS);
    user.iterations = AUTH_HASH_ITERATIONS;
    user.legacyPasswordHash = '';
    user.legacySalt = '';
    user.failedAttempts = 0;
    user.lockedUntil = '';
    saveAuthUser_(user);
    invalidateUserSessions_(user);
    const cache = CacheService.getScriptCache();
    [user.username, user.email].filter(Boolean).forEach(identifier => {
      cache.remove('login_attempts_' + sha256Hex_(String(identifier).toLowerCase()));
    });
    return { reset: true };
  } finally {
    lock.releaseLock();
  }
}

function validateNewPassword_(password) {
  if (password.length < 12 || password.length > 128) {
    throw new Error('La password deve contenere da 12 a 128 caratteri.');
  }
  const categories = [
    /[a-z]/.test(password),
    /[A-Z]/.test(password),
    /\d/.test(password),
    /[^A-Za-z0-9]/.test(password)
  ].filter(Boolean).length;
  if (categories < 3) {
    throw new Error('La password deve includere almeno tre tra lettere minuscole, maiuscole, numeri e simboli.');
  }
}

function invalidateUserSessions_(user) {
  const properties = PropertiesService.getScriptProperties();
  const allProperties = properties.getProperties();
  Object.keys(allProperties).forEach(key => {
    if (key.indexOf(AUTH_SESSION_PREFIX) !== 0) return;
    let session;
    try {
      session = JSON.parse(allProperties[key]);
    } catch (error) {
      return;
    }
    if (session && (String(session.userId || '') === String(user.userId)
      || (user.userKey && String(session.userKey || '') === String(user.userKey)))) {
      properties.deleteProperty(key);
    }
  });
}

function authorizePasswordReset_() {
  return MailApp.getRemainingDailyQuota();
}
