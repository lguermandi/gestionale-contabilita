import { describe, expect, it } from 'vitest'
import {
  getAllowedNavigationSections,
  hasPermission,
  normalizeTaxCode,
  permissionKeys,
  resolveEffectivePermissions,
  type EntityMembership,
  type RolePreset,
} from './permissions'

function membership(rolePreset: RolePreset, overrides: EntityMembership['customOverrides'] = {}): EntityMembership {
  return {
    userId: 'user-1',
    entityId: 'entity-1',
    rolePreset,
    permissions: resolveEffectivePermissions(rolePreset, overrides),
    customOverrides: overrides,
  }
}

describe('permessi granulari e ruoli', () => {
  it('assegna tutti i permessi al proprietario e i permessi amministrativi al presidente', () => {
    expect(resolveEffectivePermissions('owner')).toEqual(
      Object.fromEntries(permissionKeys.map((permission) => [permission, true])),
    )
    expect(resolveEffectivePermissions('president_admin')).toMatchObject({
      'settings.entity_write': true,
      'settings.users_manage': true,
      'payroll.read_all': true,
      'payroll.write': true,
      'payroll.read_self': false,
    })
  })

  it('limita i preset finanziario, paghe e sola lettura ai rispettivi moduli', () => {
    const finance = resolveEffectivePermissions('finance_manager')
    expect(finance).toMatchObject({
      'ledger.read': true,
      'reports.export': true,
      'invoicing.write': true,
      'tax.write': true,
      'analysis.read': true,
      'payroll.read_all': false,
      'settings.users_manage': false,
      'expenses.read': false,
    })

    expect(resolveEffectivePermissions('payroll_operator')).toMatchObject({
      'payroll.read_all': true,
      'payroll.write': true,
      'ledger.read': false,
      'settings.users_manage': false,
    })
    expect(resolveEffectivePermissions('viewer')).toMatchObject({
      'dashboard.view': true,
      'reports.read': true,
      'reports.export': false,
      'ledger.read': false,
    })
  })

  it('applica override granulari sia per concedere sia per revocare permessi', () => {
    const overrides = {
      'ledger.write': true,
      'reports.read': false,
    } as const
    const permissions = resolveEffectivePermissions('viewer', overrides)
    const viewer = membership('viewer', overrides)

    expect(permissions['ledger.write']).toBe(true)
    expect(permissions['reports.read']).toBe(false)
    expect(hasPermission(viewer, 'ledger.write')).toBe(true)
    expect(hasPermission(viewer, 'reports.read')).toBe(false)
  })

  it('isola l’accesso self-service ai soli cedolini personali', () => {
    const employee = membership('employee_self_service')

    expect(Object.values(employee.permissions).filter(Boolean)).toEqual([true])
    expect(hasPermission(employee, 'payroll.read_self')).toBe(true)
    expect(hasPermission(employee, 'payroll.read_all')).toBe(false)
    expect(hasPermission(employee, 'payroll.write')).toBe(false)
    expect(getAllowedNavigationSections(employee)).toEqual(['payroll'])
  })

  it('normalizza e valida i codici fiscali italiani', () => {
    expect(normalizeTaxCode(' rssmra 80a01h501u ')).toBe('RSSMRA80A01H501U')
    expect(normalizeTaxCode('12345678903')).toBe('12345678903')
    expect(normalizeTaxCode('')).toBe('')
    expect(() => normalizeTaxCode('RSSMRA80A01H501A')).toThrow('Codice fiscale italiano non valido.')
    expect(() => normalizeTaxCode('12345678901')).toThrow('Codice fiscale italiano non valido.')
  })
})
