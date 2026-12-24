export const ALL_SERVICE_STATUSES = ['draft', 'active', 'archived'] as const
export type ServiceStatus = (typeof ALL_SERVICE_STATUSES)[number]
