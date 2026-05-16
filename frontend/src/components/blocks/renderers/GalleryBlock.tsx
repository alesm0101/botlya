import type { Block } from '../types'

interface GalleryImage {
  url?: string
  external_url?: string
  alt?: string
  caption?: string
  link_url?: string
  link_label?: string
}

interface NormalizedImage {
  url: string
  alt: string
  caption: string
  link_url: string
  link_label: string
}

export function GalleryBlock({ block }: { block: Block }) {
  const raw = (block.content as { images?: Array<GalleryImage | string> }).images
  if (!raw?.length) return null
  const images: NormalizedImage[] = raw
    .map((entry) => (typeof entry === 'string'
      ? { url: entry, alt: '', caption: '', link_url: '', link_label: '' }
      : {
          url: entry.url || entry.external_url || '',
          alt: entry.alt ?? '',
          caption: entry.caption ?? '',
          link_url: entry.link_url ?? '',
          link_label: entry.link_label ?? '',
        }
    ))
    .filter((img) => img.url)

  if (!images.length) return null

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {images.map((img, idx) => {
        const imgEl = (
          <img
            src={img.url}
            alt={img.alt}
            className="aspect-square w-full rounded-xl object-cover"
          />
        )
        // Convention: when link_label is empty the whole image becomes the
        // link target; when set, the image stays static and a button overlays
        // at the bottom with the label.
        const wholeImageLink = img.link_url && !img.link_label
        const buttonLink = img.link_url && img.link_label
        return (
          <figure key={`${img.url}-${idx}`} className="space-y-1">
            {wholeImageLink ? (
              <a href={img.link_url} className="block">{imgEl}</a>
            ) : (
              <div className="relative">
                {imgEl}
                {buttonLink && (
                  <a
                    href={img.link_url}
                    className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-foreground px-3 py-1 text-xs font-medium text-background"
                  >
                    {img.link_label}
                  </a>
                )}
              </div>
            )}
            {img.caption && (
              <figcaption className="text-xs text-muted-foreground">{img.caption}</figcaption>
            )}
          </figure>
        )
      })}
    </div>
  )
}
