import { apiFetch } from './api'

export type ActivityType = 'page' | 'product' | 'post' | 'service' | 'appointment'

export interface ActivityItem {
  type: ActivityType
  title: string
  created_at: string
}

export interface StatEntry {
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
