import type { LucideIcon } from 'lucide-react'

export interface Block {
  id: string
  block_type: string
  content: Record<string, unknown>
  image: string
  order: number
  created_at: string
  updated_at: string
}

export interface BlockWritable {
  block_type: string
  content?: Record<string, unknown>
  order?: number
}

export interface BlockTypeConfig {
  type: string
  label: string
  icon: LucideIcon
}

export interface BlockApi {
  create: (data: BlockWritable, image?: File | null) => Promise<Block>
  update: (blockId: string, data: Partial<BlockWritable>, image?: File | null) => Promise<Block>
  remove: (blockId: string) => Promise<void>
}
