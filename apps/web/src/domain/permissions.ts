export const permissionKeys = [
  'dashboard.view',
  'ledger.read',
  'ledger.write',
  'ledger.delete',
  'ledger.lock_close',
  'reports.read',
  'reports.export',
  'invoicing.read',
  'invoicing.write',
  'invoicing.issue_delete',
  'quotes.read',
  'quotes.write',
  'expenses.read',
  'expenses.write',
  'payroll.read_all',
  'payroll.write',
  'payroll.read_self',
  'tax.read',
  'tax.write',
  'analysis.read',
  'settings.entity_write',
  'settings.users_manage',
] as const

export type PermissionKey = (typeof permissionKeys)[number]

export type RolePreset =
  | 'owner'
  | 'president_admin'
  | 'finance_manager'
  | 'payroll_operator'
  | 'employee_self_service'
  | 'viewer'

export type PermissionMap = Record<PermissionKey, boolean>
export type PermissionOverrides = Partial<Record<PermissionKey, boolean>>

export interface EntityMembership {
  userId: string
  entityId: string
  rolePreset: RolePreset
  permissions: PermissionMap
  customOverrides: PermissionOverrides
}

export type NavigationSection =
  | 'dashboard'
  | 'ledger'
  | 'reports'
  | 'invoicing'
  | 'quotes'
  | 'expenses'
  | 'payroll'
  | 'tax'
  | 'analysis'
  | 'settings'

const rolePermissions: Record<RolePreset, readonly PermissionKey[]> = {
  owner: permissionKeys,
  president_admin: permissionKeys.filter((permission) => permission !== 'payroll.read_self'),
  finance_manager: [
    'dashboard.view',
    'ledger.read',
    'ledger.write',
    'ledger.delete',
    'ledger.lock_close',
    'reports.read',
    'reports.export',
    'invoicing.read',
    'invoicing.write',
    'invoicing.issue_delete',
    'tax.read',
    'tax.write',
    'analysis.read',
  ],
  payroll_operator: ['payroll.read_all', 'payroll.write'],
  employee_self_service: ['payroll.read_self'],
  viewer: ['dashboard.view', 'reports.read'],
}

const navigationPermissions: Record<NavigationSection, readonly PermissionKey[]> = {
  dashboard: ['dashboard.view'],
  ledger: ['ledger.read', 'ledger.write', 'ledger.delete', 'ledger.lock_close'],
  reports: ['reports.read', 'reports.export'],
  invoicing: ['invoicing.read', 'invoicing.write', 'invoicing.issue_delete'],
  quotes: ['quotes.read', 'quotes.write'],
  expenses: ['expenses.read', 'expenses.write'],
  payroll: ['payroll.read_all', 'payroll.write', 'payroll.read_self'],
  tax: ['tax.read', 'tax.write'],
  analysis: ['analysis.read'],
  settings: ['settings.entity_write', 'settings.users_manage'],
}

const navigationOrder: readonly NavigationSection[] = [
  'dashboard',
  'ledger',
  'reports',
  'invoicing',
  'quotes',
  'expenses',
  'payroll',
  'tax',
  'analysis',
  'settings',
]

export function resolveEffectivePermissions(
  rolePreset: RolePreset,
  customOverrides: PermissionOverrides = {},
): PermissionMap {
  const permissions: PermissionMap = Object.fromEntries(
    permissionKeys.map((permission) => [permission, false]),
  ) as PermissionMap

  for (const permission of rolePermissions[rolePreset]) {
    permissions[permission] = true
  }

  for (const permission of permissionKeys) {
    const override = customOverrides[permission]
    if (override !== undefined) permissions[permission] = override
  }

  return permissions
}

export function hasPermission(
  membership: EntityMembership,
  permission: PermissionKey,
): boolean {
  return membership.permissions[permission] === true
}

export function getAllowedNavigationSections(
  membership: EntityMembership,
): NavigationSection[] {
  return navigationOrder.filter((section) =>
    navigationPermissions[section].some((permission) => hasPermission(membership, permission)),
  )
}

export function normalizeTaxCode(value: string | null | undefined): string {
  const normalized = (value ?? '').replace(/\s/g, '').toUpperCase()
  if (!normalized) return ''

  if (/^\d{11}$/.test(normalized)) {
    const sum = normalized.slice(0, 10).split('').reduce((total, digit, index) => {
      const number = Number(digit)
      if (index % 2 === 0) return total + number
      const doubled = number * 2
      return total + (doubled > 9 ? doubled - 9 : doubled)
    }, 0)
    const checkDigit = (10 - (sum % 10)) % 10
    if (checkDigit === Number(normalized[10])) return normalized
  } else if (
    /^[A-Z]{6}[0-9LMNPQRSTUV]{2}[ABCDEHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/.test(normalized)
    && isValidPersonalTaxCodeChecksum(normalized)
  ) {
    return normalized
  }

  throw new Error('Codice fiscale italiano non valido.')
}

function isValidPersonalTaxCodeChecksum(taxCode: string): boolean {
  const oddPositionValues: Record<string, number> = {
    '0': 1, '1': 0, '2': 5, '3': 7, '4': 9, '5': 13, '6': 15, '7': 17,
    '8': 19, '9': 21, A: 1, B: 0, C: 5, D: 7, E: 9, F: 13, G: 15, H: 17,
    I: 19, J: 21, K: 2, L: 4, M: 18, N: 20, O: 11, P: 3, Q: 6, R: 8,
    S: 12, T: 14, U: 16, V: 10, W: 22, X: 25, Y: 24, Z: 23,
  }
  const evenPositionValues = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  const sum = taxCode.slice(0, 15).split('').reduce((total, character, index) => {
    if (index % 2 === 0) return total + oddPositionValues[character]
    const value = Number.isNaN(Number(character))
      ? evenPositionValues.indexOf(character)
      : Number(character)
    return total + value
  }, 0)

  return String.fromCharCode(65 + (sum % 26)) === taxCode[15]
}
