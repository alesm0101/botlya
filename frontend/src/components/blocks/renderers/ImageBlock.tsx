import type { Block } from '../types'

export function ImageBlock({ block }: { block: Block }) {
  const { alt, caption } = block.content as { alt?: string; caption?: string }
  const src = block.image

  if (!src) return null

  return (
    <figure className="flex flex-col items-center gap-2">
      <img src={src} alt={alt ?? ''} className="max-w-full rounded-xl" />
      {caption && (
        <figcaption className="text-sm text-muted-foreground">{caption}</figcaption>
      )}
    </figure>
  )
}
