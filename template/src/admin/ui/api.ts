import type { QueryClient } from '@tanstack/react-query'
import { matchPermission } from '../control-plane/ceiling'
import { readHydratedAdminLocale } from './boot-locale'

export const ADMIN_SESSION_LOST_EVENT = 'a7s:admin-session-lost'
export const ADMIN_RECHECK_EVENT = 'a7s:admin-recheck'

// The route loader and its lazy component share this client module. Only the
// mounted layout supplies a check, never the session or its credentials.
export const adminPageGuard: { check?: (pathname: string) => Promise<void> | undefined } = {}

/**
 * Cancels in-flight slow requests first, then removes cached private entries so
 * a previous principal's responses can never render or resolve into a new session.
 */
export async function clearPrivateAdminQueries(
  queryClient: QueryClient,
  options?: { includeSession?: boolean },
): Promise<void> {
  await queryClient.cancelQueries()
  queryClient.removeQueries({
    predicate: query => (options?.includeSession === false ? query.queryKey[0] !== 'admin-session' : true),
  })
}

export interface AdminSessionData {
  readonly principal: {
    readonly kind: 'human_owner' | 'human_rbac' | 'admin_agent'
    readonly actorId: string
    readonly userId: string | null
    readonly displayName?: string | null
    readonly roles: readonly string[]
    readonly capabilities: readonly string[]
    readonly isEnvOwner: boolean
  }
  readonly site?: {
    readonly brandName?: string | null
    readonly brandLogoUrl?: string | null
    readonly defaultLocale?: string | null
    readonly sidebarDefault?: 'expanded' | 'collapsed'
  }
  readonly confirmToken: string | null
  readonly installedModules: readonly string[]
  readonly canPersist: boolean
  readonly agentControlPlaneEnabled?: boolean
  readonly humanControlPlaneEnabled?: boolean
  readonly environment: 'test' | 'live' | null
  readonly badges: {
    readonly pendingReviews: number
    readonly openTickets: number
    readonly failedMediaJobs: number
    readonly pendingApprovals?: number
  }
  readonly operations: readonly string[]
}

export function safeInternalAdminHref(href: string | null | undefined): string | null {
  if (!href) return null
  const trimmed = href.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) return null
  return trimmed
}

/**
 * Splits a sanitized internal path containing `?query` params so TanStack Router
 * preserves search parameters accurately without encoding `?` into the pathname.
 */
export function navigateInternalHref(
  navigate: (opts: { to: string; search?: () => Record<string, string>; replace?: boolean }) => unknown,
  href: string,
  options?: { replace?: boolean },
): void {
  const safe = safeInternalAdminHref(href)
  if (!safe) return
  try {
    const parsed = new URL(safe, 'https://a7s.local')
    const searchObj: Record<string, string> = {}
    for (const [k, v] of parsed.searchParams.entries()) {
      searchObj[k] = v
    }
    if (Object.keys(searchObj).length > 0) {
      void navigate({
        to: parsed.pathname,
        search: () => searchObj,
        replace: options?.replace,
      })
      return
    }
    void navigate({ to: parsed.pathname, replace: options?.replace })
  } catch {
    void navigate({ to: safe.split('?')[0] || '/admin', replace: options?.replace })
  }
}

export class AdminApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details?: Record<string, unknown>
  readonly retryAfter?: string | null

  constructor(status: number, code: string, message?: string, details?: Record<string, unknown>, retryAfter?: string | null) {
    super(message || code)
    this.name = 'AdminApiError'
    this.status = status
    this.code = code
    this.details = details
    this.retryAfter = retryAfter
  }
}

let cachedConfirmToken: string | null = null
let requests: AbortController | undefined

export function discardAdminRequests() {
  cachedConfirmToken = null
  requests?.abort()
  requests = undefined
}

export function setAdminConfirmToken(token: string | null): void {
  cachedConfirmToken = token
}

export function hasAdminCapability(session: AdminSessionData | undefined, capability: string): boolean {
  if (!session) return false
  return matchPermission(capability, new Set(session.principal.capabilities))
}

export async function adminFetch<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
    query?: Record<string, string | number | boolean | undefined | null>
    body?: unknown
    confirmToken?: string | null
    signal?: AbortSignal
  } = {},
): Promise<T> {
  const method = options.method ?? 'GET'
  const url = new URL(path, typeof window !== 'undefined' ? window.location.origin : 'https://localhost')
  if (options.query) {
    for (const [k, v] of Object.entries(options.query)) {
      if (v === undefined || v === null) continue
      url.searchParams.set(k, String(v))
    }
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  const token = options.confirmToken ?? cachedConfirmToken
  if (method !== 'GET' && token) {
    headers['X-Owner-Confirm-Token'] = token
  }

  requests ??= new AbortController()
  const signal = options.signal ?? requests.signal
  const response = await fetch(url.pathname + url.search, {
    method,
    signal,
    credentials: 'same-origin',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  })

  // A definitive session denial should not wait for a slow response body.
  if (url.pathname === '/api/admin/session' && (response.status === 401 || response.status === 403)) {
    throw new AdminApiError(response.status, `http_${response.status}`)
  }
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>
  signal.throwIfAborted()
  if (!response.ok) {
    // The session request reports its own failure directly to the layout.
    if (url.pathname !== '/api/admin/session' && typeof window !== 'undefined') {
      // Legacy analytics also reports "denied" for a missing read capability.
      const denied = response.status === 403 && data.status === 'denied' && url.pathname !== '/api/admin/analytics'
      if (response.status === 401 || denied) {
        window.dispatchEvent(new Event(ADMIN_SESSION_LOST_EVENT))
      } else if (response.status === 403) {
        window.dispatchEvent(new Event(ADMIN_RECHECK_EVENT))
      }
    }
    // Translate only the admin adapter's capability errors, never provider text.
    const message = typeof data.message === 'string' ? data.message : undefined
    const missingPermission = response.status === 403 && data.status !== 'denied' &&
      (data.error === 'forbidden' || data.error === 'capability_denied') &&
      (!message || /^Missing required capability 'admin\.[a-z0-9_.-]+'\.?$/.test(message))
    throw new AdminApiError(
      response.status,
      typeof data.error === 'string' ? data.error : `http_${response.status}`,
      missingPermission && readHydratedAdminLocale() === 'zh' ? '当前账号没有执行此操作的权限。' : message,
      typeof data.details === 'object' && data.details !== null
        ? (data.details as Record<string, unknown>)
        : undefined,
      response.headers.get('Retry-After'),
    )
  }
  return data as T
}

export async function fetchAdminSession(signal: AbortSignal): Promise<AdminSessionData> {
  signal.throwIfAborted()
  const request = new AbortController()
  const abort = () => request.abort()
  signal.addEventListener('abort', abort, { once: true })
  const timeout = setTimeout(abort, 8000)
  try {
    const session = await adminFetch<AdminSessionData>('/api/admin/session', { signal: request.signal })
    if (!session?.principal?.actorId || !Array.isArray(session.principal.capabilities) || !Array.isArray(session.principal.roles)) {
      throw new Error('Invalid admin session response')
    }
    return session
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener('abort', abort)
  }
}

export type AdminFormatLocale = 'en' | 'zh'

function toIntlLocale(locale: AdminFormatLocale | string): string {
  return locale === 'zh' ? 'zh-CN' : 'en-US'
}

export function formatMoney(
  minorAmount: number | null | undefined,
  currency = 'USD',
  locale: AdminFormatLocale = 'en',
): string {
  if (minorAmount === null || minorAmount === undefined || !Number.isFinite(minorAmount)) return '—'
  try {
    return new Intl.NumberFormat(toIntlLocale(locale), {
      style: 'currency',
      currency: currency || 'USD',
    }).format(minorAmount / 100)
  } catch {
    return `${(minorAmount / 100).toFixed(2)} ${currency}`
  }
}

export function formatEpoch(epochSec: number | null | undefined, locale: AdminFormatLocale = 'en'): string {
  if (!epochSec || !Number.isFinite(epochSec)) return '—'
  const ms = epochSec < 1e11 ? epochSec * 1000 : epochSec
  try {
    return new Intl.DateTimeFormat(toIntlLocale(locale), {
      year: 'numeric',
      month: locale === 'zh' ? '2-digit' : 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: locale !== 'zh',
    }).format(new Date(ms))
  } catch {
    return new Date(ms).toISOString().slice(0, 16).replace('T', ' ')
  }
}
