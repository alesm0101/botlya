import type { Block } from '../types'

interface GalleryImage {
  url?: string
  external_url?: string
  alt?: string
  caption?: string
}

export function GalleryBlock({ block }: { block: Block }) {
  const raw = (block.content as { images?: Array<GalleryImage | string> }).images
  if (!raw?.length) return null
  const images = raw
    .map((entry) => (typeof entry === 'string'
      ? { url: entry, alt: '', caption: '' }
      : { url: entry.url || entry.external_url || '', alt: entry.alt ?? '', caption: entry.caption ?? '' }
    ))
    .filter((img) => img.url)

  if (!images.length) return null

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {images.map((img, idx) => (
        <figure key={`${img.url}-${idx}`} className="space-y-1">
          <img
            src={img.url}
            alt={img.alt}
            className="aspect-square rounded-xl object-cover"
          />
          {img.caption && (
            <figcaption className="text-xs text-muted-foreground">{img.caption}</figcaption>
          )}
        </figure>
      ))}
    </div>
  )
}
