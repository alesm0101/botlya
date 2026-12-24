/**
 * Tiny homemade User-Agent parser. ~95% of real-world UA strings get a
 * sensible label here; edge cases fall back to "Unknown". Returns the
 * pieces useful for displaying "Chrome on macOS · desktop" in a
 * sessions / devices list.
 *
 * Lives in lib/ so any other surface that needs to display device info
 * (admin tools, audit log details, etc.) can reuse it without coupling
 * to a specific component.
 */

export type DeviceKind = 'desktop' | 'mobile' | 'tablet' | 'unknown'

export interface ParsedUserAgent {
  browser: string
  os: string
  deviceKind: DeviceKind
}

const UNKNOWN: ParsedUserAgent = {
  browser: 'Unknown',
  os: 'Unknown',
  deviceKind: 'unknown',
}

export function parseUserAgent(ua: string | null | undefined): ParsedUserAgent {
  if (!ua) return UNKNOWN

  const browser = detectBrowser(ua)
  const os = detectOs(ua)
  const deviceKind = detectDeviceKind(ua)
  return { browser, os, deviceKind }
}

function detectBrowser(ua: string): string {
  // Order matters: Edge ships with "Chrome" in the UA, OPR ships with "Chrome",
  // Safari ships with "Mobile" before "Safari". Match the more specific ones first.
  if (/Edg\//i.test(ua)) return 'Edge'
  if (/OPR\/|Opera/i.test(ua)) return 'Opera'
  if (/Firefox\/|FxiOS/i.test(ua)) return 'Firefox'
  if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) return 'Chrome'
  if (/Chromium/i.test(ua)) return 'Chromium'
  if (/Safari\//i.test(ua) && !/Chrome|Chromium/i.test(ua)) return 'Safari'
  return 'Unknown'
}

function detectOs(ua: string): string {
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS'
  if (/Android/i.test(ua)) return 'Android'
  if (/Windows NT/i.test(ua)) return 'Windows'
  if (/Mac OS X|Macintosh/i.test(ua)) return 'macOS'
  if (/CrOS/i.test(ua)) return 'ChromeOS'
  if (/Linux/i.test(ua)) return 'Linux'
  return 'Unknown'
}

function detectDeviceKind(ua: string): DeviceKind {
  if (/iPad|Tablet/i.test(ua)) return 'tablet'
  if (/Mobile|iPhone|iPod|Android.*Mobile/i.test(ua)) return 'mobile'
  // Android without "Mobile" is typically a tablet, but the major phone UAs
  // contain "Mobile" so we'd already be in the branch above.
  if (/Android/i.test(ua)) return 'tablet'
  if (/Windows|Macintosh|Linux|CrOS/i.test(ua)) return 'desktop'
  return 'unknown'
}
