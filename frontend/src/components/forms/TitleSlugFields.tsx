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
  // When true (default), the slug follows the source while the user hasn't
  // edited it (it is empty or still the slug of the previous source value).
  // Pass `false` to disable (e.g. edit mode where the existing slug should
  // never be touched implicitly).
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
                  // `field.value` is still the source before this keystroke.
                  const slug = autoSlugify ? getValues(slugName) : null
                  const follow = autoSlugify && (!slug || slug === slugify(String(field.value ?? '')))
                  field.onChange(e)
                  if (follow) {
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
