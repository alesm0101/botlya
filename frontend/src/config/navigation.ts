import {
  House,
  Package,
  FileText,
  PenLine,
  Calendar,
  Settings,
  type LucideIcon,
} from 'lucide-react'

export interface NavSubItem {
  id: string
  labelKey: string
  path: string
}

export interface NavItem {
  id: string
  labelKey: string
  icon: LucideIcon
  path: string
  children?: NavSubItem[]
}

export const contentItems: NavItem[] = [
  { id: 'dashboard', labelKey: 'nav.dashboard', icon: House, path: '/' },
  {
    id: 'products',
    labelKey: 'nav.products',
    icon: Package,
    path: '/products',
    children: [
      { id: 'products-categories', labelKey: 'nav.categories', path: '/products/categories' },
      { id: 'products-list', labelKey: 'nav.products', path: '/products' },
    ],
  },
  { id: 'pages', labelKey: 'nav.pages', icon: FileText, path: '/pages' },
  {
    id: 'blog',
    labelKey: 'nav.blog',
    icon: PenLine,
    path: '/blog',
    children: [
      { id: 'blog-categories', labelKey: 'nav.categories', path: '/blog/categories' },
      { id: 'blog-posts', labelKey: 'nav.posts', path: '/blog' },
    ],
  },
  {
    id: 'bookings',
    labelKey: 'nav.bookings',
    icon: Calendar,
    path: '/bookings',
    children: [
      { id: 'bookings-services', labelKey: 'nav.services', path: '/bookings/services' },
      { id: 'bookings-appointments', labelKey: 'nav.appointments', path: '/bookings/appointments' },
    ],
  },
]

export const systemItems: NavItem[] = [
  {
    id: 'settings',
    labelKey: 'nav.settings',
    icon: Settings,
    path: '/settings',
    children: [
      { id: 'settings-templates', labelKey: 'nav.templates', path: '/settings/templates' },
    ],
  },
]

export const allItems: NavItem[] = [...contentItems, ...systemItems]

export const mobileTabItems: NavItem[] = contentItems.slice(0, 4)
