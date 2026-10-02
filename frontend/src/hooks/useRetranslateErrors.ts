import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import type { FieldValues, Path, UseFormReturn } from 'react-hook-form'

/**
 * Client-side validation errors already on screen follow a language switch:
 * the zod schema is rebuilt with the new `t` and react-hook-form reads the
 * latest resolver, so re-validating those fields re-translates them. Only
 * those fields — re-validating everything would flag untouched fields and
 * wipe server errors (set them with `type: 'server'`).
 */
export function useRetranslateErrors<T extends FieldValues>(form: UseFormReturn<T>) {
  const { i18n } = useTranslation()
  useEffect(() => {
    const errors = form.formState.errors as Record<string, { type?: unknown } | undefined>
    const fields = Object.keys(errors)
      .filter((name) => name !== 'root' && errors[name]?.type !== 'server') as Path<T>[]
    if (fields.length > 0) void form.trigger(fields)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i18n.language])
}
