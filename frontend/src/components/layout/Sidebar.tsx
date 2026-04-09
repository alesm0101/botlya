import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { contentItems, systemItems, type NavItem } from '@/config/navigation'
import { cn } from '@/lib/utils'

function NavLink({ item, isActive }: { item: NavItem; isActive: boolean }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const Icon = item.icon

  return (
    <button
      onClick={() => navigate(item.path)}
      className={cn(
        'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors',
        isActive
          ? 'bg-indigo-50 font-semibold text-indigo-500'
          : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900',
      )}
    >
      <Icon className="h-5 w-5 shrink-0" />
      <span>{t(item.labelKey)}</span>
    </button>
  )
}

export function Sidebar() {
  const location = useLocation()

  const isActive = (item: NavItem) => {
    if (item.path === '/') return location.pathname === '/'
    return location.pathname.startsWith(item.path)
  }

  return (
    <nav className="flex flex-1 flex-col gap-1 overflow-y-auto rounded-2xl bg-white p-4 shadow-lg shadow-slate-900/5 ring-1 ring-slate-200">
      <div className="mb-2 flex items-center gap-2.5 px-3 py-2">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500">
          <span className="text-base font-bold text-white">B</span>
        </div>
        <span className="text-lg font-semibold text-slate-900">Botlya</span>
      </div>
      <div className="flex flex-col gap-0.5">
        {contentItems.map((item) => (
          <NavLink key={item.id} item={item} isActive={isActive(item)} />
        ))}
      </div>
      <div className="my-2 h-px bg-slate-100" />
      <div className="flex flex-col gap-0.5">
        {systemItems.map((item) => (
          <NavLink key={item.id} item={item} isActive={isActive(item)} />
        ))}
      </div>
    </nav>
  )
}
