/**
 * Name fields shared by every "person" payload the API returns (auth user,
 * team member, audit actor). All optional/nullable because each payload
 * carries a different subset, and blank values come back as `""` or `null`.
 * Deliberately loose (even `{}` type-checks): only pass real person payloads.
 */
export interface PersonName {
  first_name?: string | null
  last_name?: string | null
  /** Optional display handle; never an auth identifier. */
  username?: string | null
  email: string | null
}

/**
 * Returns the 1-2 letter initials used for the avatar fallback.
 * Every field is trimmed first, so whitespace-only values count as unset.
 * Rules:
 *   - If first_name + last_name present: first letter of each (e.g. "Ale Martínez" → "AM").
 *   - If only first_name: its first letter.
 *   - Fall back to username / email / 'A'.
 */
export function userInitials(user: PersonName | null | undefined): string {
  if (!user) return 'A'
  const first = user.first_name?.trim() ?? ''
  const last = user.last_name?.trim() ?? ''
  if (first && last) {
    return (first[0] + last[0]).toUpperCase()
  }
  if (first) {
    return first[0].toUpperCase()
  }
  const fallback = user.username?.trim() || user.email?.trim()
  return fallback ? fallback[0].toUpperCase() : 'A'
}

/**
 * Returns the person's display name for headers, avatars, menus, lists and
 * the audit log — the single rule used across the SPA.
 * Every field is trimmed first, so whitespace-only values count as unset.
 * Full name, else username, else email, else empty string.
 */
export function userDisplayName(user: PersonName | null | undefined): string {
  if (!user) return ''
  const full = [user.first_name?.trim(), user.last_name?.trim()].filter(Boolean).join(' ')
  return full || user.username?.trim() || user.email?.trim() || ''
}

/**
 * Whether to render the email as a secondary line under the display name.
 * False when the display name already IS the email (no name, no username),
 * compared trimmed and case-insensitively.
 */
export function shouldShowEmail(user: PersonName | null | undefined): boolean {
  const email = user?.email?.trim().toLowerCase()
  if (!email) return false
  return userDisplayName(user).toLowerCase() !== email
}

/**
 * Unambiguous label for confirmations and accessible names: the display
 * name, plus the email when the name isn't already the email (two members
 * can share a name; an irreversible action must say exactly who).
 */
export function memberLabel(user: PersonName | null | undefined): string {
  const name = userDisplayName(user)
  return shouldShowEmail(user) ? `${name} (${user?.email?.trim()})` : name
}
