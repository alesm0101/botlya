import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { Block } from '@/components/blocks/types'
import { LinkPicker, useLinkDestinations } from '@/components/blocks'

interface Props {
  open: boolean
  block: Block | null
  blockType: string | null
  saving: boolean
  onClose: () => void
  onSave: (data: { block_type: string; content: Record<string, unknown>; order: number }, image: File | null) => void
}

interface FormState {
  title: string
  body: string
  description: string
  booking_url: string
  gallery_images: string
  highlights: string
  faq: { question: string; answer: string }[]
  testimonials: { name: string; text: string; role: string }[]
  link_url: string
  link_label: string
}

const emptyState: FormState = {
  title: '',
  body: '',
  description: '',
  booking_url: '',
  gallery_images: '',
  highlights: '',
  faq: [{ question: '', answer: '' }],
  testimonials: [{ name: '', text: '', role: '' }],
  link_url: '',
  link_label: '',
}

function blockToState(block: Block | null): FormState {
  if (!block) return { ...emptyState, faq: [{ question: '', answer: '' }], testimonials: [{ name: '', text: '', role: '' }] }
  const c = block.content as Record<string, unknown>
  const str = (key: string) => (typeof c[key] === 'string' ? (c[key] as string) : '')
  const galleryArr = Array.isArray(c.images) ? (c.images as string[]) : []
  const highlightsArr = Array.isArray(c.items) ? (c.items as string[]) : []
  const faqArr = Array.isArray(c.items) ? (c.items as { question: string; answer: string }[]) : []
  const testArr = Array.isArray(c.items) ? (c.items as { name: string; text: string; role?: string }[]) : []

  return {
    title: str('title'),
    body: str('body'),
    description: str('description'),
    booking_url: str('booking_url'),
    gallery_images: galleryArr.join('\n'),
    highlights: highlightsArr.join('\n'),
    faq: faqArr.length > 0 ? faqArr.map((f) => ({ question: f.question ?? '', answer: f.answer ?? '' })) : [{ question: '', answer: '' }],
    testimonials: testArr.length > 0 ? testArr.map((t) => ({ name: t.name ?? '', text: t.text ?? '', role: t.role ?? '' })) : [{ name: '', text: '', role: '' }],
    link_url: str('link_url'),
    link_label: str('link_label'),
  }
}

function linkFields(state: FormState): Record<string, unknown> {
  if (!state.link_url && !state.link_label) return {}
  return { link_url: state.link_url, link_label: state.link_label }
}

function buildContent(type: string, state: FormState): Record<string, unknown> {
  switch (type) {
    case 'hero':
      return { title: state.title, body: state.body, ...linkFields(state) }
    case 'text':
      return { body: state.body, ...linkFields(state) }
    case 'gallery':
      return { images: state.gallery_images.split('\n').map((s) => s.trim()).filter(Boolean) }
    case 'highlights':
      return { items: state.highlights.split('\n').map((s) => s.trim()).filter(Boolean) }
    case 'booking_cta':
      return { title: state.title, description: state.description, booking_url: state.booking_url, ...linkFields(state) }
    case 'faq':
      return { items: state.faq.filter((f) => f.question.trim() || f.answer.trim()) }
    case 'testimonials':
      return { items: state.testimonials.filter((t) => t.name.trim() || t.text.trim()) }
    default:
      return {}
  }
}

const BLOCK_LABELS: Record<string, string> = {
  hero: 'Hero',
  text: 'Text',
  gallery: 'Gallery',
  highlights: 'Highlights',
  booking_cta: 'Booking CTA',
  faq: 'FAQ',
  testimonials: 'Testimonials',
}

const LINK_BLOCK_TYPES = new Set(['hero', 'text', 'booking_cta'])

export function ServiceBlockEditorSheet({ open, block, blockType, saving, onClose, onSave }: Props) {
  const { t } = useTranslation()
  const linkDestinations = useLinkDestinations()
  const [state, setState] = useState<FormState>(() => blockToState(block))
  const [image, setImage] = useState<File | null>(null)
  const [initialState, setInitialState] = useState<FormState>(() => blockToState(block))
  const [prevKey, setPrevKey] = useState(`${open}-${block?.id ?? 'new'}`)
  const [confirmDiscard, setConfirmDiscard] = useState(false)

  const type = blockType ?? block?.block_type ?? null
  const currentKey = `${open}-${block?.id ?? 'new'}`
  if (currentKey !== prevKey) {
    setPrevKey(currentKey)
    if (open) {
      const fresh = blockToState(block)
      setState(fresh)
      setInitialState(fresh)
      setImage(null)
      setConfirmDiscard(false)
    }
  }

  if (!type) return null

  const isDirty = image !== null || JSON.stringify(state) !== JSON.stringify(initialState)

  const handleSave = () => {
    onSave({ block_type: type, content: buildContent(type, state), order: block?.order ?? 0 }, image)
  }

  const handleRequestClose = () => {
    if (isDirty) setConfirmDiscard(true)
    else onClose()
  }

  const updateFaqItem = (idx: number, field: 'question' | 'answer', value: string) => {
    setState((prev) => ({
      ...prev,
      faq: prev.faq.map((f, i) => (i === idx ? { ...f, [field]: value } : f)),
    }))
  }

  const updateTestimonialItem = (idx: number, field: 'name' | 'text' | 'role', value: string) => {
    setState((prev) => ({
      ...prev,
      testimonials: prev.testimonials.map((t, i) => (i === idx ? { ...t, [field]: value } : t)),
    }))
  }

  return (
    <>
      <Dialog open={open} onOpenChange={(v) => !v && handleRequestClose()}>
        <DialogContent className="flex max-h-[85vh] flex-col gap-0 overflow-hidden sm:max-w-lg">
          <DialogHeader className="shrink-0 px-4 pt-4">
            <DialogTitle>
              {block ? `Edit ${BLOCK_LABELS[type] ?? type}` : `New ${BLOCK_LABELS[type] ?? type}`}
            </DialogTitle>
            <DialogDescription>
              {t('blocks.editDescription', { defaultValue: 'Configure the block content.' })}
            </DialogDescription>
          </DialogHeader>

          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
            {type === 'hero' && (
              <>
                <div className="grid gap-2">
                  <Label>{t('blocks.fields.title', { defaultValue: 'Title' })}</Label>
                  <Input value={state.title} onChange={(e) => setState((p) => ({ ...p, title: e.target.value }))} />
                </div>
                <div className="grid gap-2">
                  <Label>{t('blocks.fields.body', { defaultValue: 'Body' })}</Label>
                  <Textarea rows={4} value={state.body} onChange={(e) => setState((p) => ({ ...p, body: e.target.value }))} />
                </div>
                <div className="grid gap-2">
                  <Label>{t('blocks.fields.image', { defaultValue: 'Image' })}</Label>
                  <Input type="file" accept="image/*" onChange={(e) => setImage(e.target.files?.[0] ?? null)} />
                  {block?.image && !image && <p className="text-xs text-muted-foreground">{block.image}</p>}
                </div>
              </>
            )}

            {type === 'text' && (
              <div className="grid gap-2">
                <Label>{t('blocks.fields.body', { defaultValue: 'Body' })}</Label>
                <Textarea rows={10} value={state.body} onChange={(e) => setState((p) => ({ ...p, body: e.target.value }))} />
              </div>
            )}

            {type === 'gallery' && (
              <div className="grid gap-2">
                <Label>{t('blocks.fields.galleryImages', { defaultValue: 'Image URLs' })}</Label>
                <Textarea
                  rows={8}
                  placeholder="https://example.com/photo1.jpg&#10;https://example.com/photo2.jpg"
                  value={state.gallery_images}
                  onChange={(e) => setState((p) => ({ ...p, gallery_images: e.target.value }))}
                />
                <p className="text-xs text-muted-foreground">
                  {t('blocks.fields.galleryHint', { defaultValue: 'One URL per line' })}
                </p>
              </div>
            )}

            {type === 'highlights' && (
              <div className="grid gap-2">
                <Label>{t('blocks.fields.highlights', { defaultValue: 'Highlights' })}</Label>
                <Textarea
                  rows={8}
                  placeholder="30 minutes&#10;Includes wash&#10;Walk-ins welcome"
                  value={state.highlights}
                  onChange={(e) => setState((p) => ({ ...p, highlights: e.target.value }))}
                />
                <p className="text-xs text-muted-foreground">
                  {t('blocks.fields.highlightsHint', { defaultValue: 'One item per line' })}
                </p>
              </div>
            )}

            {type === 'booking_cta' && (
              <>
                <div className="grid gap-2">
                  <Label>{t('blocks.fields.title', { defaultValue: 'Title' })}</Label>
                  <Input value={state.title} onChange={(e) => setState((p) => ({ ...p, title: e.target.value }))} />
                </div>
                <div className="grid gap-2">
                  <Label>{t('blocks.fields.description', { defaultValue: 'Description' })}</Label>
                  <Textarea rows={3} value={state.description} onChange={(e) => setState((p) => ({ ...p, description: e.target.value }))} />
                </div>
                <div className="grid gap-2">
                  <Label>{t('blocks.fields.bookingUrl', { defaultValue: 'Booking URL' })}</Label>
                  <Input placeholder="https://..." value={state.booking_url} onChange={(e) => setState((p) => ({ ...p, booking_url: e.target.value }))} />
                </div>
              </>
            )}

            {type === 'faq' && (
              <div className="flex flex-col gap-4">
                <Label>{t('blocks.fields.faqItems', { defaultValue: 'Questions & Answers' })}</Label>
                {state.faq.map((item, idx) => (
                  <div key={idx} className="flex flex-col gap-2 rounded-lg border border-border p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted-foreground">#{idx + 1}</span>
                      {state.faq.length > 1 && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 text-xs text-rose-500"
                          onClick={() => setState((p) => ({ ...p, faq: p.faq.filter((_, i) => i !== idx) }))}
                        >
                          {t('blocks.fields.remove', { defaultValue: 'Remove' })}
                        </Button>
                      )}
                    </div>
                    <Input
                      placeholder={t('blocks.fields.question', { defaultValue: 'Question' })}
                      value={item.question}
                      onChange={(e) => updateFaqItem(idx, 'question', e.target.value)}
                    />
                    <Textarea
                      rows={2}
                      placeholder={t('blocks.fields.answer', { defaultValue: 'Answer' })}
                      value={item.answer}
                      onChange={(e) => updateFaqItem(idx, 'answer', e.target.value)}
                    />
                  </div>
                ))}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setState((p) => ({ ...p, faq: [...p.faq, { question: '', answer: '' }] }))}
                >
                  {t('blocks.fields.addItem', { defaultValue: '+ Add question' })}
                </Button>
              </div>
            )}

            {type === 'testimonials' && (
              <div className="flex flex-col gap-4">
                <Label>{t('blocks.fields.testimonialItems', { defaultValue: 'Testimonials' })}</Label>
                {state.testimonials.map((item, idx) => (
                  <div key={idx} className="flex flex-col gap-2 rounded-lg border border-border p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted-foreground">#{idx + 1}</span>
                      {state.testimonials.length > 1 && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 text-xs text-rose-500"
                          onClick={() => setState((p) => ({ ...p, testimonials: p.testimonials.filter((_, i) => i !== idx) }))}
                        >
                          {t('blocks.fields.remove', { defaultValue: 'Remove' })}
                        </Button>
                      )}
                    </div>
                    <Input
                      placeholder={t('blocks.fields.name', { defaultValue: 'Name' })}
                      value={item.name}
                      onChange={(e) => updateTestimonialItem(idx, 'name', e.target.value)}
                    />
                    <Textarea
                      rows={2}
                      placeholder={t('blocks.fields.testimonialText', { defaultValue: 'What they said...' })}
                      value={item.text}
                      onChange={(e) => updateTestimonialItem(idx, 'text', e.target.value)}
                    />
                    <Input
                      placeholder={t('blocks.fields.role', { defaultValue: 'Role (optional)' })}
                      value={item.role}
                      onChange={(e) => updateTestimonialItem(idx, 'role', e.target.value)}
                    />
                  </div>
                ))}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setState((p) => ({ ...p, testimonials: [...p.testimonials, { name: '', text: '', role: '' }] }))}
                >
                  {t('blocks.fields.addItem', { defaultValue: '+ Add testimonial' })}
                </Button>
              </div>
            )}

            {type && LINK_BLOCK_TYPES.has(type) && (
              <div className="grid gap-2">
                <Label className="text-sm font-medium text-foreground">
                  {t('linkPicker.section', { defaultValue: 'Link / CTA' })}
                </Label>
                <LinkPicker
                  value={state.link_url}
                  label={state.link_label}
                  destinations={linkDestinations}
                  onValueChange={(v) => setState((p) => ({ ...p, link_url: v }))}
                  onLabelChange={(v) => setState((p) => ({ ...p, link_label: v }))}
                />
              </div>
            )}
          </div>

          <DialogFooter className="shrink-0 border-t border-border px-4 pb-4 pt-3">
            <Button variant="outline" onClick={handleRequestClose} disabled={saving}>
              {t('blocks.cancel', { defaultValue: 'Cancel' })}
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? t('blocks.saving', { defaultValue: 'Saving...' }) : t('blocks.save', { defaultValue: 'Save' })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('blocks.confirmDiscard.title', { defaultValue: 'Discard changes?' })}</DialogTitle>
            <DialogDescription>{t('blocks.confirmDiscard.description', { defaultValue: 'You have unsaved changes that will be lost.' })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDiscard(false)}>
              {t('blocks.confirmDiscard.keep', { defaultValue: 'Keep editing' })}
            </Button>
            <Button variant="destructive" onClick={() => { setConfirmDiscard(false); onClose() }}>
              {t('blocks.confirmDiscard.discard', { defaultValue: 'Discard' })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
