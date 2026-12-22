import type { QueryClient } from '@tanstack/react-query'
import { matchPermission } from '../control-plane/ceiling'
import { getRequestAbortedMessage, readHydratedAdminLocale } from './boot-locale'

export const ADMIN_SESSION_LOST_EVENT = 'a7s:admin-session-lost'
export const ADMIN_RECHECK_EVENT = 'a7s:admin-recheck'
export const ADMIN_STALE_WRITE_TOAST_PREFIX = 'a7s-stale-admin-writes-'
export const ADMIN_DISCARDED_REPLY_TOAST_PREFIX = 'a7s-discarded-queued-replies-'

export function isPreservedAdminSessionToastId(id: string | number | undefined): boolean {
  if (id === undefined) return false
  const text = String(id)
  return text.startsWith(ADMIN_STALE_WRITE_TOAST_PREFIX) || text.startsWith(ADMIN_DISCARDED_REPLY_TOAST_PREFIX)
}

// The route loader and its lazy component share this client module. Only the
// mounted layout supplies a check, never the session or its credentials.
export const adminPageGuard: {
  check?: (pathname: string) => Promise<void> | undefined
  pending?: Promise<boolean>
  queueReply?: (client: QueryClient, discarded: (count: number) => void) => (() => Promise<boolean>) | undefined
  ticketDrafts?: Map<string, string>
} = {}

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
let readRequests: AbortController | undefined
let sessionGeneration = 0
const inFlightWritesByGen = new Map<number, number>()

const RAW_ABORT_MESSAGE_RE = /\bsignal is aborted\b|\buser aborted\b|\bfetch is aborted\b|\brequest aborted\b|\bthe operation was aborted\b/i

export function getAdminSessionGeneration(): number {
  return sessionGeneration
}

export function getInFlightAdminWriteCount(generation = sessionGeneration): number {
  return inFlightWritesByGen.get(generation) ?? 0
}

/**
 * Advances the admin identity/environment generation when signing out, switching
 * accounts, losing admin access, or switching environments. Returns the number
 * of in-flight write mutations belonging to the superseded generation so the UI
 * can show a single neutral notice without leaking any business data.
 *
 * Temporary same-account session check failures (e.g. HTTP 500 on navigation)
 * must NOT call this function so same-account writes still report normally.
 */
export function advanceAdminSessionGeneration(): number {
  const pending = inFlightWritesByGen.get(sessionGeneration) ?? 0
  sessionGeneration += 1
  discardAdminRequests()
  return pending
}

export function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const name = 'name' in error ? (error as { name?: unknown }).name : undefined
  if (name === 'AbortError') return true
  if (error instanceof AdminApiError) return false
  const message = 'message' in error ? (error as { message?: unknown }).message : undefined
  return typeof message === 'string' && RAW_ABORT_MESSAGE_RE.test(message)
}

/**
 * Formats an error for admin user display, ensuring raw browser English
 * AbortError / "signal is aborted without reason" text is never exposed.
 */
export function formatAdminError(error: unknown, fallback?: string): string {
  if (isAbortError(error)) return getRequestAbortedMessage()
  if (error instanceof Error && error.message.trim()) return error.message
  if (typeof error === 'string' && error.trim()) {
    return RAW_ABORT_MESSAGE_RE.test(error) ? getRequestAbortedMessage() : error
  }
  return fallback ?? getRequestAbortedMessage()
}

/**
 * Cancels only in-flight GET read requests. Already-dispatched write mutations
 * (POST/PUT/PATCH/DELETE) must never be aborted when a session check fails so
 * the operator receives the true server outcome instead of a false AbortError.
 */
export function discardAdminRequests() {
  adminPageGuard.pending = undefined
  cachedConfirmToken = null
  readRequests?.abort()
  readRequests = undefined
}

export function setAdminConfirmToken(token: string | null): void {
  cachedConfirmToken = token
}

export function hasAdminCapability(session: AdminSessionData | undefined, capability: string): boolean {
  if (!session) return false
  return matchPermission(capability, new Set(session.principal.capabilities))
}

function neverSettle<T>(): Promise<T> {
  return new Promise<T>(() => {})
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
  const isRead = method === 'GET'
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
  if (!isRead && token) {
    headers['X-Owner-Confirm-Token'] = token
  }

  const isSessionEndpoint = url.pathname === '/api/admin/session'
  const isWrite = !isRead && !isSessionEndpoint
  const requestGen = sessionGeneration
  let writeTracked = false
  if (isWrite) {
    inFlightWritesByGen.set(requestGen, (inFlightWritesByGen.get(requestGen) ?? 0) + 1)
    writeTracked = true
  }
  const releaseWrite = () => {
    if (!writeTracked) return
    writeTracked = false
    const remaining = (inFlightWritesByGen.get(requestGen) ?? 1) - 1
    if (remaining > 0) inFlightWritesByGen.set(requestGen, remaining)
    else inFlightWritesByGen.delete(requestGen)
  }
  const isStaleWrite = () => isWrite && requestGen !== sessionGeneration

  let signal = options.signal
  if (!signal && isRead) {
    readRequests ??= new AbortController()
    signal = readRequests.signal
  }
  const access = isRead && !isSessionEndpoint ? adminPageGuard.pending : undefined

  let response: Response
  try {
    response = await fetch(url.pathname + url.search, {
      method,
      ...(signal ? { signal } : {}),
      credentials: 'same-origin',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    })
  } catch (error) {
    releaseWrite()
    if (isStaleWrite()) return neverSettle<T>()
    if (!isSessionEndpoint && (signal?.aborted || isAbortError(error))) {
      throw new DOMException(getRequestAbortedMessage(), 'AbortError')
    }
    throw error
  }

  // A definitive session denial should not wait for a slow response body.
  if (isSessionEndpoint && (response.status === 401 || response.status === 403)) {
    throw new AdminApiError(response.status, `http_${response.status}`)
  }
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>
  releaseWrite()
  if (isStaleWrite()) return neverSettle<T>()

  if (signal?.aborted) {
    if (isSessionEndpoint) signal.throwIfAborted()
    throw new DOMException(getRequestAbortedMessage(), 'AbortError')
  }
  if (!response.ok) {
    // Only dispatch global session events when the response belongs to the active generation.
    if (!isSessionEndpoint && requestGen === sessionGeneration && typeof window !== 'undefined') {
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
  // Read in parallel, but never publish a new response into the previous
  // principal's cache before the navigation check agrees with its scope.
  if (access) {
    const verified = await access
    if (signal?.aborted || !verified) {
      throw new DOMException(getRequestAbortedMessage(), 'AbortError')
    }
  }
  if (isStaleWrite()) return neverSettle<T>()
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
