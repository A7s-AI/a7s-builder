import { TrendingDown, TrendingUp } from 'lucide-react'
import { Badge } from '../ui/badge'

interface DeltaBadgeProps {
  current: number | null | undefined
  previous: number | null | undefined
  zh: boolean
}

export function DeltaBadge({ current, previous, zh }: DeltaBadgeProps) {
  if (current == null || previous == null || !Number.isFinite(current) || !Number.isFinite(previous)) return null
  if (previous <= 0 && current <= 0) return null
  if (previous <= 0) {
    return (
      <Badge variant="success" className="gap-0.5 px-1.5 py-0 text-[10px]">
        <TrendingUp className="size-2.5" aria-hidden="true" />
        {zh ? '新增' : 'New'}
      </Badge>
    )
  }
  const pct = Math.round(((current - previous) / previous) * 100)
  if (!Number.isFinite(pct)) return null
  if (pct === 0) {
    return (
      <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
        0%
      </Badge>
    )
  }
  return (
    <Badge variant={pct > 0 ? 'success' : 'destructive'} className="gap-0.5 px-1.5 py-0 text-[10px]">
      {pct > 0 ? (
        <TrendingUp className="size-2.5" aria-hidden="true" />
      ) : (
        <TrendingDown className="size-2.5" aria-hidden="true" />
      )}
      {pct > 0 ? `+${pct}%` : `${pct}%`}
    </Badge>
  )
}
