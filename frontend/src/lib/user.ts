import type { AuthUser } from './auth'

/**
 * Returns the 1-2 letter initials used for the avatar fallback.
 * Rules:
 *   - If first_name + last_name present: first letter of each (e.g. "Ale Martínez" → "AM").
 *   - If only first_name: its first letter.
 *   - Fall back to username / email local-part / 'A'.
 */
export function userInitials(user: Pick<AuthUser, 'first_name' | 'last_name' | 'username' | 'email'> | null | undefined): string {
  if (!user) return 'A'
  const first = user.first_name?.trim() ?? ''
  const last = user.last_name?.trim() ?? ''
  if (first && last) {
    return (first[0] + last[0]).toUpperCase()
  }
  if (first) {
    return first[0].toUpperCase()
  }
  const username = user.username?.trim()
  if (username) return username[0].toUpperCase()
  const email = user.email?.trim()
  if (email) return email[0].toUpperCase()
  return 'A'
}

/**
 * Returns the user's display name for headers, avatars, menus.
 * Falls back to username, then email, then empty string.
 */
export function userDisplayName(user: Pick<AuthUser, 'first_name' | 'last_name' | 'username' | 'email'> | null | undefined): string {
  if (!user) return ''
  const full = [user.first_name, user.last_name].filter(Boolean).join(' ').trim()
  if (full) return full
  return user.username?.trim() || user.email || ''
}
