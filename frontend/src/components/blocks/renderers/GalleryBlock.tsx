import type { Block } from '../types'

export function GalleryBlock({ block }: { block: Block }) {
  const { images } = block.content as { images?: string[] }
  if (!images?.length) return null

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {images.map((src, idx) => (
        <img
          key={`${src}-${idx}`}
          src={src}
          alt=""
          className="aspect-square rounded-xl object-cover"
        />
      ))}
    </div>
  )
}
