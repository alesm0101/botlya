import { useTranslation } from 'react-i18next'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/shared/ui/alert-dialog'
import type { Service } from '@/shared/api/services'

function serviceName(s: Service, defaultLocale: string): string {
  const preferred = s.translations.find((t) => t.locale === defaultLocale)
  return preferred?.name ?? s.translations[0]?.name ?? ''
}

interface Props {
  defaultLocale: string
  pendingDelete: Service | null
  pendingDeactivate: Service | null
  pendingActivate: Service | null
  onCancelDelete: () => void
  onCancelDeactivate: () => void
  onCancelActivate: () => void
  onConfirmDelete: () => void
  onConfirmDeactivate: (s: Service) => void
  onConfirmActivate: (s: Service) => void
}

export function ServicesConfirmDialogs({
  defaultLocale,
  pendingDelete, pendingDeactivate, pendingActivate,
  onCancelDelete, onCancelDeactivate, onCancelActivate,
  onConfirmDelete, onConfirmDeactivate, onConfirmActivate,
}: Props) {
  const { t } = useTranslation()
  return (
    <>
      <AlertDialog
        open={pendingDeactivate !== null}
        onOpenChange={(o) => !o && onCancelDeactivate()}
      >
        <AlertDialogContent className="cmp-services-confirm-dialogs">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('services.confirmUnpublishTitle', { defaultValue: 'Unpublish this service?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('services.confirmUnpublishAllLocalesDescription', {
                defaultValue:
                  'The service will be hidden from the public site in every language. Per-locale publish state is preserved — when you reactivate the service, only translations marked as published will be visible again.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const target = pendingDeactivate
                onCancelDeactivate()
                if (target) onConfirmDeactivate(target)
              }}
            >
              {t('services.confirmUnpublishAction', { defaultValue: 'Unpublish' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={pendingActivate !== null}
        onOpenChange={(o) => !o && onCancelActivate()}
      >
        <AlertDialogContent className="cmp-services-confirm-dialogs">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('services.confirmActivateTitle', { defaultValue: 'Publish this service?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('services.confirmActivateDescription', {
                defaultValue:
                  'Only translations marked as published will be visible publicly. Drafts stay hidden until you publish them per language.',
              })}
            </AlertDialogDescription>
            {pendingActivate && (() => {
              const visible = pendingActivate.translations.flatMap((tr) =>
                tr.translation_status === 'published' ? [tr.locale.toUpperCase()] : [],
              )
              const hidden = pendingActivate.translations.flatMap((tr) =>
                tr.translation_status !== 'published' ? [`${tr.locale.toUpperCase()} (${tr.translation_status})`] : [],
              )
              return (
                <div className="space-y-1.5 text-sm text-muted-foreground">
                  <p>
                    <span className="font-medium text-foreground">
                      {t('services.confirmActivateVisible', { defaultValue: 'Will be visible:' })}
                    </span>{' '}
                    <span className="font-mono">{visible.length > 0 ? visible.join(', ') : '—'}</span>
                  </p>
                  <p>
                    <span className="font-medium text-foreground">
                      {t('services.confirmActivateHidden', { defaultValue: 'Will stay hidden:' })}
                    </span>{' '}
                    <span className="font-mono">{hidden.length > 0 ? hidden.join(', ') : '—'}</span>
                  </p>
                </div>
              )
            })()}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const target = pendingActivate
                onCancelActivate()
                if (target) onConfirmActivate(target)
              }}
            >
              {t('services.confirmActivateAction', { defaultValue: 'Publish' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={pendingDelete !== null} onOpenChange={(o) => !o && onCancelDelete()}>
        <AlertDialogContent className="cmp-services-confirm-dialogs">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('services.confirmDeleteTitle', { defaultValue: 'Move this service to trash?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('services.confirmDeleteDescription', {
                name: pendingDelete ? serviceName(pendingDelete, defaultLocale) : '',
                defaultValue: '"{{name}}" will be moved to the trash. You can restore it within 30 days from /services/trash; after that it will be permanently deleted.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction onClick={onConfirmDelete}>
              {t('common.delete', { defaultValue: 'Delete' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
