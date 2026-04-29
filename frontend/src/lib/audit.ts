import { apiFetch } from './api'

export type AuditAction =
  | 'create'
  | 'update'
  | 'delete'
  | 'restore'
  | 'permanent_delete'
  | 'translate'

export interface AuditUser {
  id: number
  username: string | null
}

export interface AuditWorkspace {
  id: string
  name: string | null
}

export interface AuditLogEntry {
  id: string
  timestamp: string
  user: AuditUser | null
  workspace: AuditWorkspace | null
  action: AuditAction
  model_name: string
  object_id: string
  object_repr: string
  metadata: Record<string, unknown>
}

interface PaginatedResponse<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

interface ListAuditLogParams {
  modelName?: string
  objectId?: string
  /** Expand to all descendants of the parent entity. Format: "Model:id"
   *  e.g. "Page:abc123" returns Page + PageTranslation + PageBlock +
   *  PageBlockTranslation rows attached to that page. Mutually exclusive
   *  with modelName/objectId. */
  relatedTo?: string
  user?: number
  action?: AuditAction
  since?: string
  until?: string
  page?: number
}

export async function listAuditLog(params: ListAuditLogParams = {}): Promise<PaginatedResponse<AuditLogEntry>> {
  const search = new URLSearchParams()
  if (params.relatedTo) {
    search.set('related_to', params.relatedTo)
  } else {
    if (params.modelName) search.set('model_name', params.modelName)
    if (params.objectId) search.set('object_id', params.objectId)
  }
  if (params.user) search.set('user', String(params.user))
  if (params.action) search.set('action', params.action)
  if (params.since) search.set('since', params.since)
  if (params.until) search.set('until', params.until)
  if (params.page) search.set('page', String(params.page))
  const qs = search.toString()
  return apiFetch(`/audit-log/${qs ? `?${qs}` : ''}`)
}
