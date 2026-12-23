export const DRAFT_KEY_PREFIX = 'studio.draft:'
export const DRAFT_OWNER_KEY = 'studio.draft:__owner'
export const DRAFT_ACCOUNT_KEY = 'studio.draft:__account'
export const DRAFT_REAUTH_KEY = 'studio.draft:__reauth'
export const DEFAULT_DRAFT_DEBOUNCE_MS = 300
const MAX_DRAFT_LENGTH = 2000
const GUEST_DRAFT_PREFIX = `${DRAFT_KEY_PREFIX}guest:`
const HELD_DRAFT_PREFIX = `${DRAFT_KEY_PREFIX}held:`

const ALLOWED_LOCALES = new Set(['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt'])
const AUTH_RETURN_PATHS = new Set(['/sign-in', '/sign-up', '/forgot-password', '/reset-password'])
const DROP_QUERY_KEYS = new Set(['token', 'login', 'reset', 'verify-email', 'password', 'turnstiletoken', 'auth', 'returnto'])
const DUMMY_ORIGIN = 'https://return-target.invalid'

export interface StorageLike {
  readonly length: number
  key(index: number): string | null
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export function defaultSessionStorage(): StorageLike | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : null
  } catch {
    return null
  }
}

export function draftStorageKey(scope: string | null | undefined, kind: string): string {
  const safeScope = typeof scope === 'string' && scope.trim() ? scope.trim() : 'guest'
  const safeKind = typeof kind === 'string' && kind.trim() ? kind.trim() : 'default'
  return `${DRAFT_KEY_PREFIX}${safeScope}:${safeKind}`
}

/**
 * Extracts the scope portion of a draft storage key, or `null` for metadata/invalid keys.
 */
export function draftKeyScope(key: string | null | undefined): string | null {
  if (typeof key !== 'string' || !key.startsWith(DRAFT_KEY_PREFIX)) return null
  const rest = key.slice(DRAFT_KEY_PREFIX.length)
  if (!rest || rest.startsWith('__')) return null
  const sep = rest.lastIndexOf(':')
  if (sep <= 0) return null
  return rest.slice(0, sep)
}

export function readDraftValue(key: string | null, storage: StorageLike | null = defaultSessionStorage()): string {
  if (!key || !storage) return ''
  try {
    const raw = storage.getItem(key)
    if (typeof raw !== 'string') return ''
    return raw.slice(0, MAX_DRAFT_LENGTH)
  } catch {
    return ''
  }
}

export function writeDraftValue(
  key: string | null,
  value: string,
  storage: StorageLike | null = defaultSessionStorage(),
): void {
  if (!key || !storage) return
  try {
    if (!value) {
      storage.removeItem(key)
    } else {
      storage.setItem(key, value.slice(0, MAX_DRAFT_LENGTH))
    }
  } catch {
    // Session storage may be full or restricted.
  }
}

export function clearDraftValue(key: string | null, storage: StorageLike | null = defaultSessionStorage()): void {
  if (!key || !storage) return
  try {
    storage.removeItem(key)
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Removes every `studio.draft:*` entry from `sessionStorage`.
 * Called on logout, account switch, or window.opener isolation so no prior
 * account's draft can ever leak to another user or workspace.
 */
export function clearAllStudioDrafts(storage: StorageLike | null = defaultSessionStorage()): void {
  if (!storage) return
  try {
    const keys: string[] = []
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i)
      if (k?.startsWith(DRAFT_KEY_PREFIX)) keys.push(k)
    }
    for (const k of keys) {
      storage.removeItem(k)
    }
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Marks existing owner-scoped drafts as awaiting same-account re-authentication
 * after a temporary 401 expiry.
 * Returns `true` only when transitioning a signed-in owner/account into pending-reauth
 * for the first time (never for unauthenticated guests or repeated 401s).
 */
export function markDraftsPendingReauth(storage: StorageLike | null = defaultSessionStorage()): boolean {
  if (!storage) return false
  try {
    const owner = storage.getItem(DRAFT_OWNER_KEY)
    const wasReauth = storage.getItem(DRAFT_REAUTH_KEY) === '1'
    if (owner) {
      if (!wasReauth) {
        migrateAllGuestDraftsOnce({ targetScope: owner, storage })
      }
      storage.setItem(DRAFT_REAUTH_KEY, '1')
      return !wasReauth
    }
    if (!wasReauth) {
      const account = storage.getItem(DRAFT_ACCOUNT_KEY)
      if (account) {
        const guestKeys: string[] = []
        for (let i = 0; i < storage.length; i += 1) {
          const k = storage.key(i)
          if (k?.startsWith(GUEST_DRAFT_PREFIX)) guestKeys.push(k)
        }
        for (const guestKey of guestKeys) {
          const suffix = guestKey.slice(GUEST_DRAFT_PREFIX.length)
          const guestValue = readDraftValue(guestKey, storage)
          clearDraftValue(guestKey, storage)
          if (!suffix || !guestValue) continue
          const heldKey = `${HELD_DRAFT_PREFIX}${suffix}`
          if (!readDraftValue(heldKey, storage)) {
            writeDraftValue(heldKey, guestValue, storage)
          }
        }
        storage.setItem(DRAFT_REAUTH_KEY, '1')
        return true
      }
    }
    return false
  } catch {
    // Ignore storage errors.
    return false
  }
}

/**
 * Moves every guest draft (`studio.draft:guest:*`) in this tab into the signed-in
 * account's scoped draft slots AT MOST ONCE and immediately removes every guest key
 * so no later account switch can inherit any guest draft.
 */
export function migrateAllGuestDraftsOnce({
  targetScope,
  storage = defaultSessionStorage(),
}: {
  readonly targetScope: string | null | undefined
  readonly storage?: StorageLike | null
}): Record<string, string> {
  const migrated: Record<string, string> = {}
  if (!storage || !targetScope || targetScope === 'guest') return migrated
  try {
    const guestKeys: string[] = []
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i)
      if (k?.startsWith(GUEST_DRAFT_PREFIX)) guestKeys.push(k)
    }
    for (const guestKey of guestKeys) {
      const kind = guestKey.slice(GUEST_DRAFT_PREFIX.length)
      const guestDraft = readDraftValue(guestKey, storage)
      // Always delete every guest key once consumed so no subsequent account can inherit it.
      clearDraftValue(guestKey, storage)
      if (!kind || !guestDraft) continue
      const targetKey = draftStorageKey(targetScope, kind)
      const existingTarget = readDraftValue(targetKey, storage)
      if (!existingTarget) {
        writeDraftValue(targetKey, guestDraft, storage)
        migrated[kind] = guestDraft
      }
    }
  } catch {
    // Ignore storage errors.
  }
  return migrated
}

/**
 * Moves a guest draft (`studio.draft:guest:<kind>`) into the signed-in account's
 * scoped draft slot AT MOST ONCE (migrating all guest kinds together) and returns
 * the resulting draft value for `kind`.
 */
export function migrateGuestDraftOnce({
  targetScope,
  kind,
  storage = defaultSessionStorage(),
}: {
  readonly targetScope: string | null | undefined
  readonly kind: string
  readonly storage?: StorageLike | null
}): string {
  if (!storage || !targetScope || targetScope === 'guest') return ''
  migrateAllGuestDraftsOnce({ targetScope, storage })
  return readDraftValue(draftStorageKey(targetScope, kind), storage)
}

/**
 * Removes all non-guest `studio.draft:*` entries (prior owner drafts and metadata)
 * while preserving `studio.draft:guest:*` entries written while signed out.
 */
export function clearPriorOwnerDraftsKeepGuest(storage: StorageLike | null = defaultSessionStorage()): void {
  if (!storage) return
  try {
    const keys: string[] = []
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i)
      if (k?.startsWith(DRAFT_KEY_PREFIX) && !k.startsWith(GUEST_DRAFT_PREFIX)) keys.push(k)
    }
    for (const k of keys) {
      storage.removeItem(k)
    }
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Reconciles tab-local drafts as soon as an authenticated Commerce account scope
 * (`accountId:scopeVersion`) is resolved, without waiting for `/studio` to open:
 * - Account changed: destroys all prior owner drafts immediately while keeping guest drafts
 *   written after expiry so they migrate once into the new account.
 * - Same account returning (re-auth or Google link): clears pending re-auth marker and keeps drafts.
 */
export function reconcileSignedInAccountIdentity({
  accountScope,
  storage = defaultSessionStorage(),
}: {
  readonly accountScope: string | null | undefined
  readonly storage?: StorageLike | null
}): { readonly switchedAccount: boolean; readonly restoredSameAccount: boolean } {
  if (!storage || !accountScope?.trim()) {
    return { switchedAccount: false, restoredSameAccount: false }
  }
  const normalized = accountScope.trim()
  try {
    const prevAccount = storage.getItem(DRAFT_ACCOUNT_KEY)
    const wasReauth = storage.getItem(DRAFT_REAUTH_KEY) === '1'
    const switchedAccount = Boolean(prevAccount && prevAccount !== normalized)
    if (switchedAccount) {
      clearPriorOwnerDraftsKeepGuest(storage)
      storage.setItem(DRAFT_ACCOUNT_KEY, normalized)
      return { switchedAccount: true, restoredSameAccount: false }
    }
    const restoredSameAccount = Boolean(prevAccount && prevAccount === normalized && wasReauth)
    if (restoredSameAccount) {
      const heldKeys: string[] = []
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i)
        if (k?.startsWith(HELD_DRAFT_PREFIX)) heldKeys.push(k)
      }
      for (const heldKey of heldKeys) {
        const suffix = heldKey.slice(HELD_DRAFT_PREFIX.length)
        const heldValue = readDraftValue(heldKey, storage)
        clearDraftValue(heldKey, storage)
        if (!suffix || !heldValue) continue
        const guestKey = `${GUEST_DRAFT_PREFIX}${suffix}`
        if (!readDraftValue(guestKey, storage)) {
          writeDraftValue(guestKey, heldValue, storage)
        }
      }
    }
    storage.setItem(DRAFT_ACCOUNT_KEY, normalized)
    if (prevAccount === normalized || !storage.getItem(DRAFT_OWNER_KEY)) {
      storage.removeItem(DRAFT_REAUTH_KEY)
    }
    return { switchedAccount: false, restoredSameAccount }
  } catch {
    return { switchedAccount: false, restoredSameAccount: false }
  }
}

/**
 * Reconciles tab-local drafts when an authenticated scope becomes active:
 * - Different account than previous owner: immediately destroys every prior owner draft while
 *   keeping any guest drafts created after expiry and migrating them once to the new account.
 * - Same account returning from re-auth: clears the re-auth marker and keeps its drafts.
 * - First sign-in from guest (or same account): migrates every `studio.draft:guest:*` kind once.
 */
export function reconcileSignedInDrafts({
  targetScope,
  storage = defaultSessionStorage(),
}: {
  readonly targetScope: string | null | undefined
  readonly storage?: StorageLike | null
}): { readonly switchedAccount: boolean; readonly restoredSameAccount: boolean; readonly migratedKinds: string[] } {
  if (!storage || !targetScope || targetScope === 'guest') {
    return { switchedAccount: false, restoredSameAccount: false, migratedKinds: [] }
  }
  try {
    const prevOwner = storage.getItem(DRAFT_OWNER_KEY)
    const wasReauth = storage.getItem(DRAFT_REAUTH_KEY) === '1'
    const switchedAccount = Boolean(prevOwner && prevOwner !== targetScope)
    const restoredSameAccount = Boolean(prevOwner && prevOwner === targetScope && wasReauth)

    if (switchedAccount) {
      clearPriorOwnerDraftsKeepGuest(storage)
      const migrated = migrateAllGuestDraftsOnce({ targetScope, storage })
      storage.setItem(DRAFT_OWNER_KEY, targetScope)
      return { switchedAccount: true, restoredSameAccount: false, migratedKinds: Object.keys(migrated) }
    }

    storage.removeItem(DRAFT_REAUTH_KEY)
    const migrated = migrateAllGuestDraftsOnce({ targetScope, storage })
    storage.setItem(DRAFT_OWNER_KEY, targetScope)
    return { switchedAccount: false, restoredSameAccount, migratedKinds: Object.keys(migrated) }
  } catch {
    return { switchedAccount: false, restoredSameAccount: false, migratedKinds: [] }
  }
}

/**
 * Validates an internal relative return target matching the repository's existing
 * `returnTo` contract (`modules/commerce/src/commerce/return.ts`): rejects cross-origin,
 * protocol-relative, backslash, encoded-slash, `/api/*`, and auth loop targets.
 */
export function sanitizeStudioReturnTo(value: unknown, fallback = '/studio'): string {
  if (typeof value !== 'string') return fallback
  const raw = value.trim()
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\') || /[\x00-\x1f\x7f]/.test(raw)) {
    return fallback
  }
  const rawPath = raw.split(/[?#]/, 1)[0] ?? ''
  if (/%2f|%5c/i.test(rawPath)) return fallback

  try {
    const url = new URL(raw, DUMMY_ORIGIN)
    if (url.origin !== DUMMY_ORIGIN) return fallback
    const pathname = url.pathname
    if (!pathname.startsWith('/') || pathname.startsWith('//') || pathname.includes('\\')) return fallback
    const route = pathname.replace(/\/+$/, '').toLowerCase()
    if (route === '/api' || route.startsWith('/api/') || AUTH_RETURN_PATHS.has(route)) return fallback

    const query = new URLSearchParams()
    for (const [k, v] of url.searchParams.entries()) {
      const lower = k.toLowerCase()
      if (DROP_QUERY_KEYS.has(lower)) continue
      if (lower === 'lang' && !ALLOWED_LOCALES.has(v)) continue
      query.set(k, v)
    }
    const search = query.toString()
    const hash = /^#[A-Za-z0-9_-]+$/.test(url.hash) ? url.hash : ''
    return `${pathname}${search ? `?${search}` : ''}${hash}` || fallback
  } catch {
    return fallback
  }
}

/**
 * Builds the sign-in URL reusing the repository's `signInHref(returnTarget, lang)` contract.
 */
export function buildStudioSignInHref(returnTarget: unknown, locale: string): string {
  const safeTarget = sanitizeStudioReturnTo(returnTarget, '/studio')
  const parsed = new URL(safeTarget, DUMMY_ORIGIN)
  parsed.searchParams.delete('lang')
  const returnTo = parsed.pathname + parsed.search + parsed.hash
  const params = new URLSearchParams({ lang: ALLOWED_LOCALES.has(locale) ? locale : 'en' })
  if (returnTo && returnTo !== '/account') {
    params.set('returnTo', returnTo)
  }
  return `/sign-in?${params.toString()}`
}

/**
 * Builds the billing top-up URL carrying a validated relative `returnTo` query parameter.
 */
export function buildStudioTopUpHref(returnTarget: unknown, locale: string): string {
  const safeTarget = sanitizeStudioReturnTo(returnTarget, '/studio')
  const parsed = new URL(safeTarget, DUMMY_ORIGIN)
  parsed.searchParams.delete('lang')
  const returnTo = parsed.pathname + parsed.search + parsed.hash
  const params = new URLSearchParams({ lang: ALLOWED_LOCALES.has(locale) ? locale : 'en' })
  if (returnTo && returnTo !== '/account' && !returnTo.startsWith('/account/')) {
    params.set('returnTo', returnTo)
  }
  return `/account/billing?${params.toString()}`
}
