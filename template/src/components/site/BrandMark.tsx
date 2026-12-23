import { useState } from 'react'
import { cn } from '../../lib/cn'
import { createdAtLeastV170, hasFaviconSvg } from '../../studio/site'

export type BrandMarkSize = 'sm' | 'md' | 'lg'

const ICON_SIZE_CLASSES: Record<BrandMarkSize, { box: string; img: string; text: string; svg: number }> = {
  sm: { box: 'size-5 rounded-[var(--radius-sm)]', img: 'h-5 w-auto max-w-24', text: 'text-[11px]', svg: 11 },
  md: { box: 'size-6 rounded-[var(--radius-sm)]', img: 'h-6 w-auto max-w-28', text: 'text-xs', svg: 13 },
  lg: { box: 'size-8 rounded-[var(--radius-sm)]', img: 'h-7 w-auto max-w-32', text: 'text-sm', svg: 15 },
}

export interface BrandMarkProps {
  readonly name: string
  readonly logoUrl?: string | null
  readonly official?: boolean
  readonly hasFavicon?: boolean
  readonly hideFallback?: boolean
  readonly size?: BrandMarkSize
  readonly hideLabel?: boolean
  readonly className?: string
  readonly labelClassName?: string
}

/**
 * Unified site brand mark shared across headers, footers, auth, account, 404,
 * studio, and admin shells.
 * Priority: officialDemo mark -> configured BRAND_LOGO_URL -> /favicon.svg (only when present) -> clean initial mark (omitted when hideFallback is true).
 */
export function BrandMark({
  name,
  logoUrl,
  official = false,
  hasFavicon = hasFaviconSvg && createdAtLeastV170,
  hideFallback = false,
  size = 'md',
  hideLabel = false,
  className,
  labelClassName,
}: BrandMarkProps) {
  const safeName = name.trim() || 'Launch Studio'
  const effectiveSrc = official ? null : (logoUrl?.trim() || (hasFavicon ? '/favicon.svg' : null))
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const spec = ICON_SIZE_CLASSES[size]

  const showImage = Boolean(effectiveSrc && failedSrc !== effectiveSrc)
  const isCustomLogo = Boolean(!official && logoUrl?.trim())

  const iconNode = official ? (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center bg-primary font-semibold text-primary-foreground shadow-xs',
        spec.box,
      )}
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" width={spec.svg} height={spec.svg} fill="currentColor">
        <path d="M10 2.5 18 9.2l-2.6 2.1L10 6.8 4.6 11.3 2 9.2 10 2.5Zm0 6.2 8 6.7-2.6 2.1L10 13l-5.4 4.5L2 15.4l8-6.7Z" />
      </svg>
    </span>
  ) : showImage && effectiveSrc ? (
    <img
      src={effectiveSrc}
      alt=""
      aria-hidden="true"
      data-brand-logo={isCustomLogo ? 'custom' : 'favicon'}
      onError={() => setFailedSrc(effectiveSrc)}
      className={cn(
        'shrink-0 object-contain',
        isCustomLogo ? spec.img : cn(spec.box, 'object-cover'),
      )}
    />
  ) : hideFallback ? null : (
    <span
      aria-hidden="true"
      data-brand-logo="fallback"
      className={cn(
        'inline-flex shrink-0 items-center justify-center bg-primary font-semibold text-primary-foreground shadow-xs',
        spec.box,
        spec.text,
      )}
    >
      {Array.from(safeName)[0]?.toUpperCase() || 'A'}
    </span>
  )

  if (hideLabel) {
    return iconNode
  }

  return (
    <span className={cn('inline-flex min-w-0 max-w-full items-center gap-2', className)}>
      {iconNode}
      <span
        title={safeName}
        className={cn(
          'min-w-0 truncate font-display text-[15px] font-[var(--heading-weight)] tracking-tight text-foreground',
          labelClassName,
        )}
      >
        {safeName}
      </span>
    </span>
  )
}
