import { useFormContext } from 'react-hook-form'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  FormControl, FormField, FormItem, FormLabel, FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { slugify } from '@/lib/utils'

interface Props {
  // Path of the source field whose value seeds the slug (e.g., "title", "name").
  sourceName: string
  sourceLabel: string
  // Path of the slug field. Defaults to "slug".
  slugName?: string
  slugLabel?: string
  slugPlaceholder: string
  regenerateAriaLabel: string
  // Optional helper text shown below the slug input.
  slugHint?: string
  // When true (default), typing into the source auto-fills the slug — only
  // when the slug is currently empty. Pass `false` to disable (e.g. edit
  // mode where the existing slug should never be touched implicitly).
  autoSlugify?: boolean
}

export function TitleSlugFields({
  sourceName,
  sourceLabel,
  slugName = 'slug',
  slugLabel = 'Slug',
  slugPlaceholder,
  regenerateAriaLabel,
  slugHint,
  autoSlugify = true,
}: Props) {
  const { control, getValues, setValue } = useFormContext()
  return (
    <>
      <FormField
        control={control}
        name={sourceName}
        render={({ field }) => (
          <FormItem className="cmp-title-slug-fields space-y-1.5">
            <FormLabel>{sourceLabel}</FormLabel>
            <FormControl>
              <Input
                {...field}
                onChange={(e) => {
                  field.onChange(e)
                  if (autoSlugify && !getValues(slugName)) {
                    setValue(slugName, slugify(e.target.value), { shouldValidate: true })
                  }
                }}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={control}
        name={slugName}
        render={({ field }) => (
          <FormItem className="space-y-1.5">
            <FormLabel>{slugLabel}</FormLabel>
            <div className="flex gap-2">
              <FormControl>
                <Input className="font-mono text-sm" placeholder={slugPlaceholder} {...field} />
              </FormControl>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setValue(
                  slugName,
                  slugify(String(getValues(sourceName) ?? '')),
                  { shouldDirty: true, shouldValidate: true },
                )}
                aria-label={regenerateAriaLabel}
              >
                <RefreshCw className="h-4 w-4" />
              </Button>
            </div>
            {slugHint && (
              <p className="text-xs text-muted-foreground">{slugHint}</p>
            )}
            <FormMessage />
          </FormItem>
        )}
      />
    </>
  )
}
