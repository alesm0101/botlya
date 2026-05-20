import type { Block } from '../types'

interface GalleryImage {
  id?: string
  url?: string
  external_url?: string
  alt?: string
  caption?: string
  link_url?: string
  link_label?: string
}

interface NormalizedImage {
  id: string
  url: string
  alt: string
  caption: string
  link_url: string
  link_label: string
}

// Defense in depth — the BE already validates `link_url` schemes, but the
// public payload may also serve legacy data migrated from the old
// `content.images` URL list. Block anything that could execute in the
// browser (javascript:, data:, vbscript:, file:) and protocol-relative
// URLs (`//host/x`) which the browser navigates off-origin without an
// explicit scheme.
function sanitizeLinkUrl(url: string): string {
  if (!url) return ''
  // Reject any embedded ASCII tab / CR / LF — browsers strip these during
  // URL parsing per the WHATWG spec, so `/<TAB>\host` collapses to `/\host`
  // and navigates off-origin even though the literal value doesn't match
  // the protocol-relative pattern.
  if (/[\t\r\n]/.test(url)) return ''
  const trimmed = url.trim()
  if (!trimmed) return ''
  if (trimmed.startsWith('/')) {
    // `//host/x` (protocol-relative) and `/\host/x` (WHATWG backslash
    // equivalent) both navigate off-origin in modern browsers. Reject.
    if (trimmed.startsWith('//') || trimmed[1] === '\\') return ''
    return trimmed
  }
  const lower = trimmed.toLowerCase()
  if (
    lower.startsWith('http://') ||
    lower.startsWith('https://') ||
    lower.startsWith('mailto:') ||
    lower.startsWith('tel:')
  ) return trimmed
  return ''
}

export function GalleryBlock({ block }: { block: Block }) {
  const raw = (block.content as { images?: Array<GalleryImage | string> }).images
  if (!raw?.length) return null
  const images: NormalizedImage[] = raw.flatMap((entry, idx) => {
    const normalized: NormalizedImage = typeof entry === 'string'
      ? { id: `legacy-${idx}`, url: entry, alt: '', caption: '', link_url: '', link_label: '' }
      : {
          id: entry.id ?? `${entry.url ?? entry.external_url ?? 'img'}-${idx}`,
          url: entry.url || entry.external_url || '',
          alt: entry.alt ?? '',
          caption: entry.caption ?? '',
          link_url: sanitizeLinkUrl(entry.link_url ?? ''),
          link_label: entry.link_label ?? '',
        }
    return normalized.url ? [normalized] : []
  })

  if (!images.length) return null

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {images.map((img) => {
        const imgEl = (
          <img
            src={img.url}
            alt={img.alt}
            loading="lazy"
            decoding="async"
            className="aspect-square w-full rounded-xl object-cover"
          />
        )
        // Convention: when link_label is empty the whole image becomes the
        // link target; when set, the image stays static and a button overlays
        // at the bottom with the label.
        const wholeImageLink = img.link_url && !img.link_label
        const buttonLink = img.link_url && img.link_label
        return (
          <figure key={img.id} className="space-y-1">
            {wholeImageLink ? (
              <a
                href={img.link_url}
                rel="noopener noreferrer ugc"
                className="block"
              >
                {imgEl}
              </a>
            ) : (
              <div className="relative">
                {imgEl}
                {buttonLink && (
                  <a
                    href={img.link_url}
                    rel="noopener noreferrer ugc"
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
