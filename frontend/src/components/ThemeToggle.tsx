import { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Moon, Sun } from 'lucide-react'

export function ThemeToggle() {
  const { t } = useTranslation()
  const [isDark, setIsDark] = useState(() =>
    document.documentElement.classList.contains('dark')
  )

  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add('dark')
    } else {
      document.documentElement.classList.remove('dark')
    }
  }, [isDark])

  return (
    <div className="flex items-center gap-1" role="group" aria-label={t('common.themeToggle')}>
      <button
        type="button"
        aria-label={t('common.lightMode')}
        aria-pressed={!isDark}
        disabled={!isDark}
        onClick={() => setIsDark(false)}
        className={`p-1.5 rounded-md transition-colors ${
          !isDark
            ? 'text-foreground bg-muted cursor-default'
            : 'text-muted-foreground hover:text-foreground hover:bg-muted'
        }`}
      >
        <Sun className="h-3.5 w-3.5" />
      </button>
      <span className="text-xs text-muted-foreground">/</span>
      <button
        type="button"
        aria-label={t('common.darkMode')}
        aria-pressed={isDark}
        disabled={isDark}
        onClick={() => setIsDark(true)}
        className={`p-1.5 rounded-md transition-colors ${
          isDark
            ? 'text-foreground bg-muted cursor-default'
            : 'text-muted-foreground hover:text-foreground hover:bg-muted'
        }`}
      >
        <Moon className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}
