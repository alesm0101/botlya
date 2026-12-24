export type Theme = 'system' | 'light' | 'dark'

/** Apply a theme to the document root and persist it to localStorage as a
 *  pre-auth cache. Server (`user.theme`) is the source of truth on login —
 *  the auth store re-invokes this with the server value to overwrite the cache. */
export function applyTheme(theme: Theme): void {
  localStorage.setItem('theme', theme)
  const root = document.documentElement
  if (theme === 'dark') {
    root.classList.add('dark')
  } else if (theme === 'light') {
    root.classList.remove('dark')
  } else {
    if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
      root.classList.add('dark')
    } else {
      root.classList.remove('dark')
    }
  }
}
