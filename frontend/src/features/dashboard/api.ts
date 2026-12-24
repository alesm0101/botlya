import { apiFetch } from '@/shared/api/client'

export type ActivityType = 'page' | 'product' | 'post' | 'service' | 'appointment'

interface ActivityItem {
  type: ActivityType
  title: string
  created_at: string
}

interface StatEntry {
  published: number
  draft: number
}

export interface DashboardStats {
  products: StatEntry
  pages: StatEntry
  posts: StatEntry
  services: StatEntry
  appointments: StatEntry
  recent_activity: ActivityItem[]
}

export async function getDashboardStats(): Promise<DashboardStats> {
  return apiFetch<DashboardStats>('/dashboard/stats/')
}
