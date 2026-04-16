import { Calendar } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import type { Block } from '../types'

export function BookingCtaBlock({ block }: { block: Block }) {
  const { t } = useTranslation()
  const { title, description, booking_url } = block.content as {
    title?: string
    description?: string
    booking_url?: string
  }

  return (
    <div className="flex flex-col items-center gap-4 rounded-2xl bg-slate-50 p-8 text-center">
      <Calendar className="h-10 w-10 text-slate-400" />
      {title && <h3 className="text-xl font-semibold text-slate-900">{title}</h3>}
      {description && <p className="max-w-md text-sm text-slate-600">{description}</p>}
      <Button asChild size="lg">
        <a href={booking_url ?? '#'}>
          {t('blocks.bookingCta.button', { defaultValue: 'Book now' })}
        </a>
      </Button>
    </div>
  )
}
