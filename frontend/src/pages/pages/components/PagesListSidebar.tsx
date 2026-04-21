import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { cn } from '@/lib/utils'
import { deletePage, type Page } from '@/lib/pages'
import { usePagesContext } from '../pages-context'
import { NewPageDialog } from './NewPageDialog'
import { toast } from 'sonner'

function primaryTitle(page: Page, defaultLocale: string): string {
  const preferred = page.translations.find((t) => t.locale === defaultLocale)
  return preferred?.title ?? page.translations[0]?.title ?? '(untitled)'
}

function primarySlug(page: Page, defaultLocale: string): string {
  const preferred = page.translations.find((t) => t.locale === defaultLocale)
  return preferred?.slug ?? page.translations[0]?.slug ?? ''
}

export function PagesListSidebar() {
  const { t } = useTranslation()
  const { pages, loading, error, defaultLocale, removePage } = usePagesContext()
  const navigate = useNavigate()
  const { id: currentPageId } = useParams<{ id: string }>()
  const [newOpen, setNewOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Page | null>(null)

  const handleDelete = async () => {
    if (!deleteTarget) return
    try {
      await deletePage(deleteTarget.id)
      removePage(deleteTarget.id)
      toast.success(t('pages.deleted', { defaultValue: 'Page deleted' }))
      if (currentPageId === deleteTarget.id) navigate('/pages')
    } catch {
      toast.error(t('pages.deleteError', { defaultValue: 'Could not delete page' }))
    }
    setDeleteTarget(null)
  }

  return (
    <div className="flex h-full flex-col rounded-xl border border-border bg-card">
      <div className="flex items-center justify-between gap-2 border-b border-border p-3">
        <h2 className="text-sm font-semibold text-foreground">
          {t('pages.title', { defaultValue: 'Pages' })}
        </h2>
        <Button size="sm" onClick={() => setNewOpen(true)}>
          <Plus className="mr-1 h-4 w-4" />
          {t('pages.newPage', { defaultValue: 'New page' })}
        </Button>
      </div>
      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <div className="space-y-2 p-3">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : error ? (
          <p className="p-3 text-sm text-destructive">{error}</p>
        ) : pages.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">
            {t('pages.empty', { defaultValue: 'No pages yet' })}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {pages.map((page) => {
              const isCurrent = currentPageId === page.id
              return (
                <li
                  key={page.id}
                  className={cn(
                    'flex items-center gap-2 px-3 py-2 text-sm',
                    isCurrent && 'bg-accent/60 border-l-2 border-l-indigo-500',
                  )}
                >
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left"
                    onClick={() => navigate(`/pages/${page.id}`)}
                  >
                    <div className="truncate font-medium text-foreground">
                      {primaryTitle(page, defaultLocale)}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      /{primarySlug(page, defaultLocale)} · {page.status} ·{' '}
                      {page.translations.map((tr) => tr.locale).join(', ') || '—'}
                    </div>
                  </button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setDeleteTarget(page)}
                    aria-label={t('common.delete', { defaultValue: 'Delete' })}
                  >
                    <Trash2 className="h-4 w-4 text-muted-foreground" />
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <NewPageDialog open={newOpen} onOpenChange={setNewOpen} />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('pages.confirmDeleteTitle', { defaultValue: 'Move to trash' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget
                ? t('pages.confirmDeleteDescription', {
                    title: primaryTitle(deleteTarget, defaultLocale),
                    defaultValue: 'Delete "{{title}}"?',
                  })
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete}>
              {t('common.delete', { defaultValue: 'Delete' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
