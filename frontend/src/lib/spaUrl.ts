/**
 * Links to SPA routes and the SPA mount path (VITE_BASE_PATH).
 *
 * Rule: paths are STORED without the SPA base (e.g. block content keeps
 * `/p/acme/main/services/haircut`), so content stays portable — it doesn't
 * depend on where the SPA is mounted and the customer's own site can use it.
 * The base is added only when the SPA RENDERS a raw link (`<a href>`,
 * `<link href>`, `window.location`). `<Link to>` / `navigate()` don't need
 * this: the router's `basename` already prefixes them.
 */

/** SPA base without trailing slash: "" when mounted at "/", "/app" under "/app/". */
export const SPA_BASE = import.meta.env.BASE_URL.replace(/\/$/, '')

/** `/p/x` → `/app/p/x` when the SPA is served under `/app/`. Absolute URLs
 *  (`https://…`, `mailto:`, `tel:`) and anchors are returned untouched. */
export function spaHref(path: string): string {
  if (!path.startsWith('/') || path.startsWith('//')) return path
  return `${SPA_BASE}${path}`
}

/** Absolute URL (origin + base + path), e.g. for `<link rel="alternate">`. */
export function spaAbsoluteUrl(path: string): string {
  return `${window.location.origin}${spaHref(path)}`
}

/** Inverse of `spaHref`: strip the SPA base from a pathname ("/app" → "/"). */
export function stripSpaBase(pathname: string): string {
  if (!SPA_BASE) return pathname
  if (pathname === SPA_BASE) return '/'
  return pathname.startsWith(`${SPA_BASE}/`) ? pathname.slice(SPA_BASE.length) : pathname
}
