import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'

export function PagesLayout() {
  return (
    <div>
      <MobileBreadcrumbBar />
      <div className="p-6 lg:p-8">
        <h1 className="text-2xl font-bold text-foreground">Pages</h1>
        <p className="mt-2 text-muted-foreground">
          The pages editor (tree, blocks, translations) is being rebuilt for the
          canonical-entity + translations-table model. Manage pages in the Django
          admin meanwhile.
        </p>
      </div>
    </div>
  )
}
