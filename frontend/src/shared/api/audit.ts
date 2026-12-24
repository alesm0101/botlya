import { apiFetch } from './client'

export type AuditAction =
  | 'create'
  | 'update'
  | 'delete'
  | 'restore'
  | 'permanent_delete'
  | 'translate'

interface AuditUser {
  id: string
  first_name: string | null
  last_name: string | null
  username: string | null
  email: string | null
}

interface AuditWorkspace {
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
  modelName?: string | string[]
  objectId?: string
  /** Expand to all descendants of the parent entity. Format: "Model:id"
   *  e.g. "Page:abc123" returns Page + PageTranslation + PageBlock +
   *  PageBlockTranslation rows attached to that page. Mutually exclusive
   *  with objectId. modelName narrows the expansion if both are passed. */
  relatedTo?: string
  user?: string
  action?: AuditAction | AuditAction[]
  since?: string
  until?: string
  page?: number
}

export async function listAuditLog(params: ListAuditLogParams = {}): Promise<PaginatedResponse<AuditLogEntry>> {
  const search = new URLSearchParams()
  if (params.relatedTo) {
    search.set('related_to', params.relatedTo)
  } else if (params.objectId) {
    search.set('object_id', params.objectId)
  }
  if (params.modelName) {
    const value = Array.isArray(params.modelName) ? params.modelName.join(',') : params.modelName
    if (value) search.set('model_name', value)
  }
  if (params.action) {
    const value = Array.isArray(params.action) ? params.action.join(',') : params.action
    if (value) search.set('action', value)
  }
  if (params.user) search.set('user', String(params.user))
  if (params.since) search.set('since', params.since)
  if (params.until) search.set('until', params.until)
  if (params.page) search.set('page', String(params.page))
  const qs = search.toString()
  return apiFetch(`/audit-log/${qs ? `?${qs}` : ''}`)
}
