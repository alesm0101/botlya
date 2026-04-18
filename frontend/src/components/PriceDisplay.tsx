import { useTranslation } from 'react-i18next'
import type { PriceType } from '@/lib/services'

interface PriceDisplayProps {
  price: string | null
  priceMax?: string | null
  priceType: PriceType
  className?: string
}

export function PriceDisplay({ price, priceMax, priceType, className = '' }: PriceDisplayProps) {
  const { t } = useTranslation()

  if (priceType === 'free') {
    return <span className={className}>{t('price.free', { defaultValue: 'Free' })}</span>
  }

  if (!price) return null

  if (priceType === 'from') {
    return (
      <span className={className}>
        {t('price.from', { defaultValue: 'From' })} ${price}
      </span>
    )
  }

  if (priceType === 'range' && priceMax) {
    return <span className={className}>${price} – ${priceMax}</span>
  }

  return <span className={className}>${price}</span>
}
