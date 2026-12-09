import { useEntityStore } from '../stores/entityStore'
import { useGasSessionStore } from '../stores/gasSessionStore'
import type { PermissionKey } from '../domain/permissions'

export function useHasPermission(permission: PermissionKey): boolean {
  const activeEntityId = useEntityStore((state) => state.activeEntityId)
  const activeEntity = useEntityStore((state) => state.entities.find((entity) => entity.id === activeEntityId))
  const storedPermissions = useGasSessionStore((state) => state.permissionsByEntity[activeEntityId || ''])
  const permissions = activeEntity?.permissions || storedPermissions
  return permissions?.[permission] === true
}
