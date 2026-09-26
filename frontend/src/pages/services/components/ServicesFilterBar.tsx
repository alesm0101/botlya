import type { Dispatch, SetStateAction } from 'react'
import { useTranslation } from 'react-i18next'
import { Filter, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import type { ServiceCategory } from '@/lib/services'
import { ALL_SERVICE_STATUSES, type ServiceStatus } from './services-filters-shared'

function categoryName(c: ServiceCategory, defaultLocale: string): string {
  const preferred = c.translations.find((t) => t.locale === defaultLocale)
  return preferred?.name ?? c.translations[0]?.name ?? '(untitled)'
}

interface Props {
  search: string
  setSearch: (v: string) => void
  statusFilter: Set<ServiceStatus>
  setStatusFilter: Dispatch<SetStateAction<Set<ServiceStatus>>>
  categoryFilter: Set<string>
  setCategoryFilter: Dispatch<SetStateAction<Set<string>>>
  staleOnly: boolean
  setStaleOnly: Dispatch<SetStateAction<boolean>>
  categories: ServiceCategory[]
  defaultLocale: string
}

export function ServicesFilterBar({
  search, setSearch,
  statusFilter, setStatusFilter,
  categoryFilter, setCategoryFilter,
  staleOnly, setStaleOnly,
  categories, defaultLocale,
}: Props) {
  const { t } = useTranslation()
  const isFiltering =
    statusFilter.size !== ALL_SERVICE_STATUSES.length || categoryFilter.size > 0 || staleOnly

  const clearFilters = () => {
    setStatusFilter(new Set(ALL_SERVICE_STATUSES))
    setCategoryFilter(new Set())
    setStaleOnly(false)
  }

  return (
    <div className="cmp-services-filter-bar flex flex-wrap items-center gap-2">
      <div className="relative min-w-[220px] flex-1">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('services.searchPlaceholder', { defaultValue: 'Search by name or slug…' })}
          className="pl-8"
        />
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="outline"
              size="icon"
              className="relative shrink-0"
              aria-label={t('services.filter.button', { defaultValue: 'Filter' })}
            >
              <Filter className="h-4 w-4" />
              {isFiltering && (
                <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-indigo-500" />
              )}
            </Button>
          }
        />
        <DropdownMenuContent align="end" sideOffset={6} className="w-64">
          <DropdownMenuGroup>
            <DropdownMenuLabel>
              {t('services.filter.statusLabel', { defaultValue: 'Status' })}
            </DropdownMenuLabel>
            {ALL_SERVICE_STATUSES.map((s) => (
              <DropdownMenuItem
                key={s}
                closeOnClick={false}
                onClick={() => {
                  setStatusFilter((prev) => {
                    const next = new Set(prev)
                    if (next.has(s)) next.delete(s)
                    else next.add(s)
                    return next
                  })
                }}
                className="flex items-center justify-between gap-3"
              >
                <span>{t(`services.status.${s}`, { defaultValue: s })}</span>
                <Switch checked={statusFilter.has(s)} className="pointer-events-none" />
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>
              {t('services.filter.categoryLabel', { defaultValue: 'Categories' })}
            </DropdownMenuLabel>
            <DropdownMenuItem
              closeOnClick={false}
              onClick={() => {
                setCategoryFilter((prev) => {
                  const next = new Set(prev)
                  if (next.has('__none__')) next.delete('__none__')
                  else next.add('__none__')
                  return next
                })
              }}
              className="flex items-center justify-between gap-3"
            >
              <span className="italic">
                {t('services.fields.noCategory', { defaultValue: '(no category)' })}
              </span>
              <Switch checked={categoryFilter.has('__none__')} className="pointer-events-none" />
            </DropdownMenuItem>
            {categories.map((c) => (
              <DropdownMenuItem
                key={c.id}
                closeOnClick={false}
                onClick={() => {
                  setCategoryFilter((prev) => {
                    const next = new Set(prev)
                    if (next.has(c.id)) next.delete(c.id)
                    else next.add(c.id)
                    return next
                  })
                }}
                className="flex items-center justify-between gap-3"
              >
                <span className="truncate">{categoryName(c, defaultLocale)}</span>
                <Switch checked={categoryFilter.has(c.id)} className="pointer-events-none" />
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>
              {t('services.filter.translationsLabel', { defaultValue: 'Translations' })}
            </DropdownMenuLabel>
            <DropdownMenuItem
              closeOnClick={false}
              onClick={() => setStaleOnly((v) => !v)}
              className="flex items-center justify-between gap-3"
            >
              <span>{t('services.filter.staleOnly', { defaultValue: 'With stale translations' })}</span>
              <Switch checked={staleOnly} className="pointer-events-none" />
            </DropdownMenuItem>
          </DropdownMenuGroup>
          {isFiltering && (
            <>
              <DropdownMenuSeparator />
              <button
                type="button"
                className="w-full rounded-md px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
                onClick={clearFilters}
              >
                {t('services.filter.reset', { defaultValue: 'Clear filters' })}
              </button>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
