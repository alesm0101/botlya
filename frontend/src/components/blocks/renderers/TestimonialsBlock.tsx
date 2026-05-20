import { Quote } from 'lucide-react'
import type { Block } from '../types'

interface Testimonial {
  name: string
  text: string
  role?: string
}

export function TestimonialsBlock({ block }: { block: Block }) {
  const { items } = block.content as { items?: Testimonial[] }
  if (!items?.length) return null

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {items.map((t) => (
        <div key={`${t.name}|${t.text}`} className="flex flex-col gap-3 rounded-xl bg-background p-5">
          <Quote className="h-5 w-5 text-slate-300" />
          <p className="text-sm text-foreground">{t.text}</p>
          <div className="mt-auto">
            <p className="text-sm font-medium text-foreground">{t.name}</p>
            {t.role && <p className="text-xs text-muted-foreground">{t.role}</p>}
          </div>
        </div>
      ))}
    </div>
  )
}
