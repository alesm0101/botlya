import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { ArrowLeft } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'
import { useBreadcrumbStore } from '@/stores/breadcrumb'
import {
  getTemplate,
  updateTemplate,
  type PageTemplate,
} from '@/lib/templates'
import { canEdit } from '@/lib/permissions'
import { useAuthStore } from '@/stores/auth'
import { TemplateBlockEditor } from './components/TemplateBlockEditor'

export function TemplateEditorPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()
  const templateId = Number(id)

  const user = useAuthStore((s) => s.user)
  const editAllowed = canEdit(user)
  const setBreadcrumbExtra = useBreadcrumbStore((s) => s.setExtraLabel)

  const [template, setTemplate] = useState<PageTemplate | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [nameEdit, setNameEdit] = useState('')

  useEffect(() => {
    setLoading(true)
    getTemplate(templateId)
      .then((t) => {
        setTemplate(t)
        setNameEdit(t.name)
        setLoading(false)
      })
      .catch((err: { detail?: string }) => {
        setError(err.detail ?? 'Could not load template')
        setLoading(false)
      })
  }, [templateId])

  useEffect(() => {
    if (template) setBreadcrumbExtra(template.name)
    return () => setBreadcrumbExtra(null)
  }, [template?.name, setBreadcrumbExtra])

  const handleSaveName = async () => {
    if (!template || nameEdit === template.name) return
    setSaving(true)
    try {
      const updated = await updateTemplate(template.id, { name: nameEdit })
      setTemplate(updated)
      toast.success(t('templates.toasts.saved'))
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('templates.errors.save'))
    } finally {
      setSaving(false)
    }
  }

  const handleToggleActive = async (active: boolean) => {
    if (!template) return
    setTemplate({ ...template, active })
    try {
      const updated = await updateTemplate(template.id, { active })
      setTemplate(updated)
      toast.success(active ? t('templates.toasts.activated') : t('templates.toasts.deactivated'))
    } catch (err: unknown) {
      setTemplate(template)
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('templates.errors.save'))
    }
  }

  return (
    <div>
      <MobileBreadcrumbBar />
      <div className="flex flex-col gap-4 p-6 lg:p-8">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => navigate('/products/templates')}>
            <ArrowLeft className="h-4 w-4" />
            {t('templates.editor.back')}
          </Button>
        </div>

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {loading ? (
          <div className="flex flex-col gap-4">
            <Skeleton className="h-40 w-full rounded-2xl" />
            <Skeleton className="h-64 w-full rounded-2xl" />
          </div>
        ) : template ? (
          <div className="flex flex-col gap-4">
            {/* Template metadata */}
            <div className="flex flex-col gap-4 rounded-2xl bg-white p-6 ring-1 ring-slate-200">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h1 className="text-lg font-semibold text-slate-900">{template.name}</h1>
                  <Badge variant="secondary">
                    {t(`templates.entityTypes.${template.entity_type}`)}
                  </Badge>
                </div>
                <Switch
                  checked={template.active}
                  onCheckedChange={handleToggleActive}
                  disabled={!editAllowed}
                  aria-label={t('templates.editor.active')}
                />
              </div>

              {editAllowed && (
                <div className="flex items-end gap-3">
                  <div className="flex-1">
                    <Label htmlFor="template-name">{t('templates.editor.name')}</Label>
                    <Input
                      id="template-name"
                      value={nameEdit}
                      onChange={(e) => setNameEdit(e.target.value)}
                    />
                  </div>
                  <Button
                    size="sm"
                    onClick={handleSaveName}
                    disabled={saving || nameEdit === template.name}
                  >
                    {t('pages.editor.save')}
                  </Button>
                </div>
              )}
            </div>

            {/* Template blocks */}
            <TemplateBlockEditor
              templateId={template.id}
              entityType={template.entity_type}
              blocks={template.blocks}
              canEdit={editAllowed}
              onChange={(blocks) => setTemplate({ ...template, blocks })}
            />
          </div>
        ) : null}
      </div>
    </div>
  )
}
