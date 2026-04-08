import { useTranslation } from 'react-i18next'
import { Outlet } from 'react-router'
import { Bot } from 'lucide-react'
import { ThemeToggle } from '@/components/ThemeToggle'

export function AuthLayout() {
  const { t } = useTranslation()

  return (
    <div className="flex min-h-screen">
      {/* Left panel - Decorative */}
      <div className="hidden flex-1 flex-col bg-muted dark:bg-black lg:flex relative overflow-hidden">
        <div className="flex flex-1 items-center justify-center">
          <div className="absolute -left-16 -top-16 h-32 w-32 rounded-full bg-primary/10" />
          <div className="absolute -right-8 bottom-0 h-24 w-24 rounded-full bg-primary/5" />
          <div className="absolute left-8 bottom-8 h-16 w-16 rounded-full bg-primary/15" />
          {/* Semicircle 1 */}
          <div
            className="absolute top-1/4 left-1/3 w-48 h-24 bg-amber-300/40"
            style={{ borderTopLeftRadius: '50% 100%', borderTopRightRadius: '50% 100%' }}
          />
          {/* Semicircle 2 */}
          <div
            className="absolute bottom-1/3 right-1/4 w-40 h-20 bg-violet-400/30"
            style={{ borderBottomLeftRadius: '50% 100%', borderBottomRightRadius: '50% 100%' }}
          />
          {/* Triangle 1 */}
          <div
            className="absolute top-2/3 left-1/4 w-0 h-0 border-l-[40px] border-l-transparent border-r-[40px] border-r-transparent border-b-[70px] border-b-teal-400/25"
          />
          {/* Triangle 2 */}
          <div
            className="absolute top-1/3 right-12 w-0 h-0 border-l-[30px] border-l-transparent border-r-[30px] border-r-transparent border-t-[52px] border-t-rose-400/20"
          />

          <div className="relative z-10 flex flex-col items-center gap-4 px-12 text-center">
            <h2 className="text-2xl font-semibold text-foreground">
              {t('auth.tagline')}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t('auth.taglineSubtitle')}
            </p>
          </div>
        </div>
      </div>

      {/* Right panel - Form */}
      <div className="flex w-full max-w-[640px] flex-col px-8 py-8 lg:px-12 dark:bg-zinc-900">
        <div className="flex flex-1 flex-col justify-center">
          <div className="mb-8 flex items-center gap-2">
            <Bot className="h-8 w-8 text-primary" />
            <span className="text-xl font-bold text-primary">Botlya</span>
          </div>
          <Outlet />
        </div>

        {/* Theme toggle */}
        <div className="flex justify-center py-4">
          <ThemeToggle />
        </div>
      </div>
    </div>
  )
}
