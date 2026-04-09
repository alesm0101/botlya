import {
  House,
  Package,
  FileText,
  PenLine,
  Calendar,
  Settings,
  type LucideIcon,
} from 'lucide-react'

export interface NavItem {
  id: string
  labelKey: string
  icon: LucideIcon
  path: string
}

export const contentItems: NavItem[] = [
  { id: 'dashboard', labelKey: 'nav.dashboard', icon: House, path: '/' },
  { id: 'products', labelKey: 'nav.products', icon: Package, path: '/products' },
  { id: 'pages', labelKey: 'nav.pages', icon: FileText, path: '/pages' },
  { id: 'blog', labelKey: 'nav.blog', icon: PenLine, path: '/blog' },
  { id: 'bookings', labelKey: 'nav.bookings', icon: Calendar, path: '/bookings' },
]

export const systemItems: NavItem[] = [
  { id: 'settings', labelKey: 'nav.settings', icon: Settings, path: '/settings' },
]

export const allItems: NavItem[] = [...contentItems, ...systemItems]

export const mobileTabItems: NavItem[] = contentItems.slice(0, 4)
