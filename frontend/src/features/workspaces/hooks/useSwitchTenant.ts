import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { localizedErrorOr } from '@/shared/api/client'
import { useWorkspaceStore, WorkspaceSwitchError, type PendingSetup } from '@/shared/stores/workspace'

/**
 * Switch to a tenant (activates its first workspace server-side) with the
 * shared feedback: success toast, the 2FA-setup branch handed to
 * `onRequires2FASetup`, and translated errors. Used by the header tenant
 * switcher and the staff "Pick a tenant" screen. Resolves to true when the
 * switch completed.
 */
export function useSwitchTenant(onRequires2FASetup: (setup: PendingSetup) => void) {
  const { t } = useTranslation()
  const switchTenant = useWorkspaceStore((s) => s.switchTenant)

  return useCallback(async (tenant: { id: string; name: string }): Promise<boolean> => {
    try {
      const result = await switchTenant(tenant.id)
      if (result.kind === 'requires_2fa_setup') {
        const target = useWorkspaceStore.getState().workspaces.find((w) => w.tenant === tenant.id)
        onRequires2FASetup({ setupToken: result.setup_token, targetWorkspaceId: target?.id ?? '', targetName: tenant.name })
        return false
      }
      toast.success(t('tenant.toasts.switched', { name: tenant.name }))
      return true
    } catch (err: unknown) {
      if (err instanceof WorkspaceSwitchError) {
        toast.error(err.code === 'workspaces_loading' ? t('tenant.toasts.loading') : t('tenant.toasts.noWorkspace'))
        return false
      }
      toast.error(localizedErrorOr(err, t('tenant.toasts.switchError')))
      return false
    }
  }, [switchTenant, onRequires2FASetup, t])
}
