import { Check } from 'lucide-react'
import type { Block } from '../types'

export function HighlightsBlock({ block }: { block: Block }) {
  const { items } = block.content as { items?: string[] }
  if (!items?.length) return null

  return (
    <ul className="flex flex-col gap-2">
      {items.map((item, idx) => (
        <li key={idx} className="flex items-center gap-2 text-sm text-foreground">
          <Check className="h-4 w-4 shrink-0 text-emerald-500" />
          {item}
        </li>
      ))}
    </ul>
  )
}
