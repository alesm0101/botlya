import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'

export function ServiceEditorPage() {
  return (
    <div>
      <MobileBreadcrumbBar />
      <div className="p-6 lg:p-8">
        <h1 className="text-2xl font-bold text-foreground">Service editor</h1>
        <p className="mt-2 text-muted-foreground">
          The service editor is being rebuilt to support the canonical-entity + translations-table model.
          Admin users can manage services and translations via the Django admin in the meantime.
        </p>
      </div>
    </div>
  )
}
