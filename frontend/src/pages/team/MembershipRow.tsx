import { useWatch, type Control, type FieldValues, type Path } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { Checkbox } from '@/components/ui/checkbox'
import { FormField } from '@/components/ui/form'
import { Label } from '@/components/ui/label'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'

/**
 * Single workspace-membership row. Lives in its own component so the
 * `useWatch` subscription that drives the role select's `disabled`
 * state is scoped to ONE row. Without this, every checkbox/role change
 * would re-render the entire modal (the parent form's `watch()` reads
 * subscribe at the component level).
 */
interface Props<TForm extends FieldValues> {
  control: Control<TForm>
  rowKey: string
  workspaceId: string
  workspaceName: string
  /** When false, the checkbox + role select are read-only and the row dims. */
  editable?: boolean
  /** Field paths inside the parent form. */
  selectedPath: Path<TForm>
  rolePath: Path<TForm>
  idPrefix: string
}

export function MembershipRow<TForm extends FieldValues>(props: Props<TForm>) {
  const {
    control, rowKey, workspaceId, workspaceName,
    editable = true, selectedPath, rolePath, idPrefix,
  } = props
  const { t } = useTranslation()
  const isSelected = useWatch({ control, name: selectedPath }) as boolean

  return (
    <div
      key={rowKey}
      aria-disabled={!editable}
      className={`cmp-membership-row flex items-center justify-between gap-2 rounded p-1 ${!editable ? 'opacity-50' : ''}`}
      title={!editable ? t('team.editor.readOnlyTooltip', { defaultValue: 'You are not an admin of this workspace.' }) : undefined}
    >
      <div className="flex items-center gap-2">
        <FormField
          control={control}
          name={selectedPath}
          render={({ field }) => (
            <Checkbox
              id={`${idPrefix}-${workspaceId}`}
              checked={Boolean(field.value)}
              disabled={!editable}
              onCheckedChange={(v) => field.onChange(v === true)}
            />
          )}
        />
        <Label htmlFor={`${idPrefix}-${workspaceId}`} className="text-sm font-normal">
          {workspaceName}
        </Label>
      </div>
      <FormField
        control={control}
        name={rolePath}
        render={({ field }) => (
          <Select
            value={field.value}
            onValueChange={(v) => v && field.onChange(v)}
            disabled={!editable || !isSelected}
          >
            <SelectTrigger
              className="h-7 w-28 text-xs"
              aria-label={t('team.roleFor', { workspace: workspaceName })}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="viewer">viewer</SelectItem>
              <SelectItem value="editor">editor</SelectItem>
              <SelectItem value="admin">admin</SelectItem>
            </SelectContent>
          </Select>
        )}
      />
    </div>
  )
}
