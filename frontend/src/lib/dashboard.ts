import { apiFetch } from './api'

export interface DashboardStats {
  total_products: number
  total_pages: number
  published_posts: number
  upcoming_appointments: number
}

export async function getDashboardStats(): Promise<DashboardStats> {
  return apiFetch<DashboardStats>('/dashboard/stats/')
}
