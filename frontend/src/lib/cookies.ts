/**
 * Read a single cookie by name. Returns null when the cookie isn't set.
 *
 * Centralised here so callers don't have to spread `document.cookie` regex
 * literals across components — accessing `document` directly is fine for
 * browser-only utilities but it's nicer to keep the DOM coupling in one
 * place that's easy to mock in tests.
 */
export function getCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`))
  return match ? decodeURIComponent(match[1]) : null
}
