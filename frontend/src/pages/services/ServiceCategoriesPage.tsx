import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'

export function ServiceCategoriesPage() {
  return (
    <div>
      <MobileBreadcrumbBar />
      <div className="p-6 lg:p-8">
        <h1 className="text-2xl font-bold text-foreground">Service categories</h1>
        <p className="mt-2 text-muted-foreground">
          Service categories management UI is being rebuilt for the canonical-entity + translations-table model.
        </p>
      </div>
    </div>
  )
}
