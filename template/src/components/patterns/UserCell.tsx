import { cn } from '../../lib/cn'
import { Badge } from '../ui/badge'
import { CopyButton } from './CopyButton'
import { useAdminLocale } from '../../admin/ui/i18n'

export interface UserCellProps {
  readonly userId: string | null | undefined
  readonly displayName?: string | null
  readonly subtitle?: string | null
  readonly status?: 'active' | 'banned' | 'deleted'
  readonly onOpen?: (userId: string) => void
  readonly className?: string
}

/**
 * Deterministic 6-color zero-purple avatar palette (optical blue, emerald, warm terracotta,
 * coral crimson, ocean teal, refined slate) tuned for crisp light & dark readability.
 */
const AVATAR_TONES: readonly string[] = [
  'bg-sky-500/14 text-sky-700 ring-sky-500/25 dark:bg-sky-400/16 dark:text-sky-300 dark:ring-sky-400/30',
  'bg-emerald-500/14 text-emerald-700 ring-emerald-500/25 dark:bg-emerald-400/16 dark:text-emerald-300 dark:ring-emerald-400/30',
  'bg-amber-500/16 text-amber-800 ring-amber-500/28 dark:bg-amber-400/16 dark:text-amber-300 dark:ring-amber-400/30',
  'bg-rose-500/14 text-rose-700 ring-rose-500/25 dark:bg-rose-400/16 dark:text-rose-300 dark:ring-rose-400/30',
  'bg-teal-500/14 text-teal-700 ring-teal-500/25 dark:bg-teal-400/16 dark:text-teal-300 dark:ring-teal-400/30',
  'bg-zinc-500/14 text-zinc-700 ring-zinc-500/22 dark:bg-zinc-400/16 dark:text-zinc-300 dark:ring-zinc-400/28',
]

export function avatarToneClass(seed: string): string {
  let hash = 0
  for (let i = 0; i < seed.length; i += 1) {
    hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length] ?? AVATAR_TONES[0]!
}

export function avatarInitials(displayName?: string | null, fallbackId?: string): string {
  const clean = displayName?.trim()
  if (clean) {
    const parts = clean.split(/\s+/).filter(Boolean)
    if (parts.length >= 2) {
      return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase()
    }
    return clean.slice(0, 2).toUpperCase()
  }
  return (fallbackId ?? '??').slice(0, 2).toUpperCase()
}

function shortId(id: string): string {
  return id.length > 14 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id
}

export function UserCell({ userId, displayName, subtitle, status, onOpen, className }: UserCellProps) {
  const { t } = useAdminLocale()
  if (!userId) {
    return <span className="text-xs text-muted-foreground">—</span>
  }
  const initials = avatarInitials(displayName, userId)
  const label = displayName?.trim() || shortId(userId)
  const profileHref = `/admin/users/${encodeURIComponent(userId)}`

  return (
    <div className={cn('flex min-w-0 items-center gap-2.5', className)}>
      <div
        aria-hidden="true"
        className={cn(
          'flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold tracking-tight ring-1 ring-inset',
          avatarToneClass(userId),
        )}
      >
        {initials}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          {onOpen ? (
            <a
              href={profileHref}
              onClick={event => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
                  return
                }
                event.preventDefault()
                event.stopPropagation()
                onOpen(userId)
              }}
              className="truncate rounded-xs text-left text-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {label}
            </a>
          ) : (
            <span className="truncate text-sm font-medium text-foreground">{label}</span>
          )}
          {status === 'banned' ? (
            <Badge variant="destructive" className="h-4.5 px-1.5 text-[10px]">
              {t('common.banned')}
            </Badge>
          ) : status === 'deleted' ? (
            <Badge variant="outline" className="h-4.5 px-1.5 text-[10px]">
              {t('common.deleted')}
            </Badge>
          ) : null}
        </div>
        <div className="flex items-center gap-1 text-xs text-muted-foreground">
          <span className="truncate font-mono">{subtitle ?? shortId(userId)}</span>
          <CopyButton value={userId} label={`${t('common.copy')} ${userId}`} className="size-5" />
        </div>
      </div>
    </div>
  )
}
