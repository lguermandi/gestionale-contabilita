import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { AuthenticatedUser } from '../api/ledgerApi'
import type { PermissionMap } from '../domain/permissions'

interface GasSessionState {
  token: string | null
  user: AuthenticatedUser | null
  permissionsByEntity: Record<string, PermissionMap>
  setToken: (token: string) => void
  setSession: (token: string, user: AuthenticatedUser) => void
  setEntityPermissions: (permissionsByEntity: Record<string, PermissionMap>) => void
  clearToken: () => void
}

export const useGasSessionStore = create<GasSessionState>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      permissionsByEntity: {},
      setToken: (token) => set({ token }),
      setSession: (token, user) => set({ token, user }),
      setEntityPermissions: (permissionsByEntity) => set({ permissionsByEntity }),
      clearToken: () => set({ token: null, user: null, permissionsByEntity: {} }),
    }),
    {
      name: 'gas-session',
      partialize: (state) => ({
        token: state.token,
        user: state.user,
        permissionsByEntity: state.permissionsByEntity,
      }),
    },
  ),
)