import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'

export function PageEditorPage() {
  return (
    <div>
      <MobileBreadcrumbBar />
      <div className="p-6 lg:p-8">
        <h1 className="text-2xl font-bold text-foreground">Page editor</h1>
        <p className="mt-2 text-muted-foreground">
          The page editor is being rebuilt to support the canonical-entity + translations-table model.
          Admin users can manage pages and translations via the Django admin in the meantime.
        </p>
      </div>
    </div>
  )
}
