import type { Block } from './types'
import { HeroBlock } from './renderers/HeroBlock'
import { TextBlock } from './renderers/TextBlock'
import { ImageBlock } from './renderers/ImageBlock'
import { GalleryBlock } from './renderers/GalleryBlock'
import { HighlightsBlock } from './renderers/HighlightsBlock'
import { FaqBlock } from './renderers/FaqBlock'
import { TestimonialsBlock } from './renderers/TestimonialsBlock'
import { BookingCtaBlock } from './renderers/BookingCtaBlock'

const RENDERERS: Record<string, React.ComponentType<{ block: Block }>> = {
  hero: HeroBlock,
  text: TextBlock,
  image: ImageBlock,
  gallery: GalleryBlock,
  highlights: HighlightsBlock,
  faq: FaqBlock,
  testimonials: TestimonialsBlock,
  cta: BookingCtaBlock,
  booking: BookingCtaBlock,
}

interface BlockRendererProps {
  blocks: Block[]
}

export function BlockRenderer({ blocks }: BlockRendererProps) {
  const sorted = [...blocks].sort((a, b) => a.order - b.order)

  return (
    <div className="flex flex-col gap-8">
      {sorted.map((block) => {
        const Component = RENDERERS[block.block_type]
        if (!Component) return null
        return <Component key={block.id} block={block} />
      })}
    </div>
  )
}
