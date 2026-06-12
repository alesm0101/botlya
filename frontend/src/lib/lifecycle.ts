/** Shared restore-conflict contract for soft-deleted content (ticket 86ca7w9va).
 *
 * Restoring an entity/translation whose slug was reused by a live row returns
 * `409 { code: "slug_conflict", conflicts: [...] }`. Retrying with
 * `override: true` re-slugs the RESTORED item (`home` → `home-2`) — the live
 * row's URL is never touched. Restoring a single translation whose locale was
 * recreated returns `409 { code: "locale_conflict" }` with no override.
 */

export interface SlugConflict {
  locale: string
  slug: string
  /** id of the live entity currently holding the slug */
  held_by: string
}

export interface RestoreConflictError {
  status?: number
  code?: string
  conflicts?: SlugConflict[]
  detail?: string
}

export function isSlugConflict(err: unknown): err is RestoreConflictError {
  const e = err as RestoreConflictError
  return e?.status === 409 && e?.code === 'slug_conflict'
}

export function isLocaleConflict(err: unknown): err is RestoreConflictError {
  const e = err as RestoreConflictError
  return e?.status === 409 && e?.code === 'locale_conflict'
}

export function isCategoryInUse(err: unknown): boolean {
  const e = err as { status?: number; code?: string }
  return e?.status === 409 && e?.code === 'category_in_use'
}
