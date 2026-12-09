import { afterEach, describe, expect, it } from 'vitest'
import { resolveEffectivePermissions } from '../domain/permissions'
import { useGasSessionStore } from './gasSessionStore'

afterEach(() => {
  useGasSessionStore.getState().clearToken()
})

describe('sessione GAS', () => {
  it('memorizza il profilo e i permessi per entità e li elimina al logout', () => {
    const user = {
      userId: 'user-1',
      username: 'mario',
      fullName: 'Mario Rossi',
      email: 'mario@example.it',
      taxCode: 'RSSMRA80A01H501U',
    }
    const permissions = resolveEffectivePermissions('viewer')

    useGasSessionStore.getState().setSession('session-token', user)
    useGasSessionStore.getState().setEntityPermissions({ 'entity-1': permissions })

    expect(useGasSessionStore.getState()).toMatchObject({
      token: 'session-token',
      user,
      permissionsByEntity: { 'entity-1': permissions },
    })

    useGasSessionStore.getState().clearToken()

    expect(useGasSessionStore.getState()).toMatchObject({
      token: null,
      user: null,
      permissionsByEntity: {},
    })
  })
})
