import {
  House,
  Package,
  FileText,
  PenLine,
  Sparkles,
  Calendar,
  Settings,
  Users,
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
    id: 'services',
    labelKey: 'nav.services',
    icon: Sparkles,
    path: '/services',
    children: [
      { id: 'services-list', labelKey: 'nav.services', path: '/services' },
      { id: 'services-categories', labelKey: 'nav.categories', path: '/services/categories' },
    ],
  },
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
      { id: 'bookings-appointments', labelKey: 'nav.appointments', path: '/bookings/appointments' },
    ],
  },
]

export const systemItems: NavItem[] = [
  { id: 'team', labelKey: 'nav.team', icon: Users, path: '/team' },
  { id: 'settings', labelKey: 'nav.settings', icon: Settings, path: '/settings' },
]

export const allItems: NavItem[] = [...contentItems, ...systemItems]

export const mobileTabItems: NavItem[] = contentItems.slice(0, 4)
