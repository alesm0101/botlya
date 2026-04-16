import type { Block } from '../types'

export function TextBlock({ block }: { block: Block }) {
  const { body } = block.content as { body?: string }
  if (!body) return null

  return (
    <div className="prose prose-slate max-w-none">
      <p className="whitespace-pre-wrap">{body}</p>
    </div>
  )
}
