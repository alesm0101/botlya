/** Shared restore-conflict contract for soft-deleted content (ticket 86ca7w9va).
 *
 * Restoring an entity/translation whose slug was reused by a live row returns
 * `409 { code: "slug_conflict", conflicts: [...] }`. Retrying with
 * `override: true` re-slugs the RESTORED item (`home` → `home-2`) — the live
 * row's URL is never touched. Restoring a single translation whose locale was
 * recreated returns `409 { code: "locale_conflict" }` with no override.
 *
 * IMPORTANT: `apiFetch` flattens DRF error bodies for display, which joins
 * arrays of objects into strings — `conflicts` must be read from the
 * preserved `err.body`, never from the flattened top level.
 */

export interface SlugConflict {
  locale: string
  slug: string
  /** id of the live entity currently holding the slug */
  held_by: string
}

interface ConflictErrorShape {
  status?: number
  code?: string
  detail?: string
  body?: unknown
}

export function isSlugConflict(err: unknown): boolean {
  const e = err as ConflictErrorShape
  return e?.status === 409 && e?.code === 'slug_conflict'
}

export function isLocaleConflict(err: unknown): boolean {
  const e = err as ConflictErrorShape
  return e?.status === 409 && e?.code === 'locale_conflict'
}

export function isCategoryInUse(err: unknown): boolean {
  const e = err as ConflictErrorShape
  return e?.status === 409 && e?.code === 'category_in_use'
}

/** Extract the structured conflict list from the UNFLATTENED body of a
 *  409 slug_conflict error. Defensive: returns [] for anything malformed. */
export function getSlugConflicts(err: unknown): SlugConflict[] {
  const body = (err as ConflictErrorShape)?.body as
    | { conflicts?: unknown }
    | undefined
  if (!Array.isArray(body?.conflicts)) return []
  return body.conflicts.filter(
    (c): c is SlugConflict =>
      !!c && typeof c === 'object'
      && typeof (c as SlugConflict).locale === 'string'
      && typeof (c as SlugConflict).slug === 'string',
  )
}
