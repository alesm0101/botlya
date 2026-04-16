import type { Block } from '../types'

export function HeroBlock({ block }: { block: Block }) {
  const { title, body } = block.content as { title?: string; body?: string }
  const image = block.image || (block.content as { image?: string }).image

  return (
    <section className="relative overflow-hidden rounded-2xl bg-slate-900 px-8 py-20 text-center text-white">
      {image && (
        <img
          src={image}
          alt={title ?? ''}
          className="absolute inset-0 h-full w-full object-cover opacity-40"
        />
      )}
      <div className="relative z-10 flex flex-col items-center gap-4">
        {title && <h1 className="text-4xl font-bold">{title}</h1>}
        {body && <p className="max-w-xl text-lg text-slate-200">{body}</p>}
      </div>
    </section>
  )
}
