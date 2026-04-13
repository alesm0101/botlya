import { useTranslation } from 'react-i18next'
import { Code } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { getVariablesForEntityType, type TemplateEntityType } from '@/lib/templates'

interface Props {
  entityType: TemplateEntityType
  onInsert: (variable: string) => void
}

export function VariablePicker({ entityType, onInsert }: Props) {
  const { t } = useTranslation()
  const variables = getVariablesForEntityType(entityType)

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50/50 p-3">
      <div className="flex items-center gap-2">
        <Code className="h-4 w-4 text-slate-500" />
        <span className="text-xs font-medium text-slate-600">
          {t('templates.variablePicker.title')}
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {variables.map((v) => (
          <Button
            key={v.key}
            type="button"
            variant="outline"
            size="sm"
            className="h-auto px-2 py-1 font-mono text-xs"
            onClick={() => onInsert(v.key)}
            title={v.label}
          >
            {v.key}
          </Button>
        ))}
      </div>
      <p className="text-xs text-slate-400">
        {t('templates.variablePicker.hint')}
      </p>
    </div>
  )
}
