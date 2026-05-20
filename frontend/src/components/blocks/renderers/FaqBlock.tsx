import type { Block } from '../types'

interface FaqItem {
  question: string
  answer: string
}

export function FaqBlock({ block }: { block: Block }) {
  const { items } = block.content as { items?: FaqItem[] }
  if (!items?.length) return null

  return (
    <div className="flex flex-col gap-4">
      {items.map((item) => (
        <details key={item.question} className="group rounded-xl border border-border px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium text-foreground">
            {item.question}
          </summary>
          <p className="mt-2 text-sm text-muted-foreground">{item.answer}</p>
        </details>
      ))}
    </div>
  )
}
