import { useTranslation } from 'react-i18next'
import { Bell, ChevronsUpDown } from 'lucide-react'
import { useAuthStore } from '@/stores/auth'

export function Header() {
  const { t } = useTranslation()
  const { user } = useAuthStore()

  return (
    <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3 lg:static lg:z-auto lg:mx-6 lg:bg-transparent lg:px-0 lg:py-4">
      {/* Mobile: logo */}
      <div className="flex items-center gap-2 lg:hidden">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500">
          <span className="text-base font-bold text-white">B</span>
        </div>
        <span className="text-lg font-semibold text-slate-900">Botlya</span>
      </div>

      {/* Desktop: breadcrumb */}
      <div className="hidden items-center gap-2 text-sm lg:flex">
        <span className="text-slate-400">{t('nav.dashboard')}</span>
        <span className="text-slate-300">/</span>
        <span className="font-medium text-slate-900">{t('nav.home')}</span>
      </div>

      {/* Right side */}
      <div className="flex items-center gap-4">
        {/* Mobile: workspace switcher only */}
        <button className="flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-1.5 text-sm ring-1 ring-slate-200 transition-colors hover:bg-slate-200 lg:hidden">
          <div className="flex h-5.5 w-5.5 items-center justify-center rounded bg-indigo-500">
            <span className="text-[10px] font-bold text-white">M</span>
          </div>
          <span className="font-medium text-slate-700">My Store</span>
          <ChevronsUpDown className="h-3.5 w-3.5 text-slate-400" />
        </button>
        {/* Desktop: bell + avatar */}
        <button
          className="relative hidden lg:block"
          title={t('header.notifications')}
        >
          <Bell className="h-5 w-5 text-slate-400" />
        </button>
        <div className="hidden h-8 w-8 items-center justify-center rounded-full bg-indigo-500 lg:flex">
          <span className="text-sm font-semibold uppercase text-white">
            {user?.first_name?.[0] || user?.username?.[0] || 'A'}
          </span>
        </div>
      </div>
    </header>
  )
}
