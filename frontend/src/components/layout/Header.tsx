import { useTranslation } from 'react-i18next'
import { Bell, ChevronsUpDown } from 'lucide-react'
import { useAuthStore } from '@/stores/auth'

export function Header() {
  const { t } = useTranslation()
  const { user } = useAuthStore()

  return (
    <header className="sticky top-0 z-10 flex min-h-[64px] items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3 lg:static lg:z-auto lg:mx-6 lg:mt-4 lg:min-h-[72px] lg:bg-transparent lg:px-0 lg:py-4">
      <div className="flex items-center gap-2 text-sm">
        <span className="text-slate-400">{t('nav.dashboard')}</span>
        <span className="text-slate-300">/</span>
        <span className="font-medium text-slate-900">{t('nav.home')}</span>
      </div>
      <div className="flex items-center gap-4">
        <button className="flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-1.5 text-sm ring-1 ring-slate-200 transition-colors hover:bg-slate-200">
          <div className="flex h-5.5 w-5.5 items-center justify-center rounded bg-indigo-500">
            <span className="text-[10px] font-bold text-white">M</span>
          </div>
          <span className="font-medium text-slate-700">My Store</span>
          <ChevronsUpDown className="h-3.5 w-3.5 text-slate-400" />
        </button>
        <button className="relative" title={t('header.notifications')}>
          <Bell className="h-5 w-5 text-slate-400" />
        </button>
        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-500">
          <span className="text-sm font-semibold text-white">
            {user?.first_name?.[0] || user?.username?.[0] || 'A'}
          </span>
        </div>
      </div>
    </header>
  )
}
