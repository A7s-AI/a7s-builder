const changed = 'starter:account-changed'
const studioDraftPrefix = 'studio.draft:'
const studioDraftGuestPrefix = `${studioDraftPrefix}guest:`
const studioDraftHeldPrefix = `${studioDraftPrefix}held:`
const studioDraftOwnerKey = 'studio.draft:__owner'
const studioDraftAccountKey = 'studio.draft:__account'
const studioDraftReauthKey = 'studio.draft:__reauth'
export type AccountChangeReason = 'sign-in' | 'sign-out' | 'workspace-switch' | 'reset'
const VALID_REASONS = new Set<AccountChangeReason>(['sign-in', 'sign-out', 'workspace-switch', 'reset'])
let bus: BroadcastChannel | undefined
function events() {
  if (typeof BroadcastChannel !== 'undefined') bus ??= new BroadcastChannel(changed)
  return bus
}

export function parseAccountChangeReason(raw: unknown): AccountChangeReason {
  if (typeof raw !== 'string') return 'reset'
  if (VALID_REASONS.has(raw as AccountChangeReason)) return raw as AccountChangeReason
  const sep = raw.indexOf(':')
  if (sep > 0) {
    const prefix = raw.slice(0, sep) as AccountChangeReason
    if (VALID_REASONS.has(prefix)) return prefix
  }
  return 'reset'
}

function clearStudioDraftsForTransition(reason: AccountChangeReason) {
  try {
    if (typeof sessionStorage === 'undefined') return
    const keys: string[] = []
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const key = sessionStorage.key(i)
      if (key?.startsWith(studioDraftPrefix)) keys.push(key)
    }
    if (reason !== 'sign-in') {
      for (const key of keys) sessionStorage.removeItem(key)
      return
    }
    // Preserve guest drafts and the current owner's drafts until identity reconciliation confirms ownership.
    const ownerScope = sessionStorage.getItem(studioDraftOwnerKey)
    const accountScope = sessionStorage.getItem(studioDraftAccountKey)
    const expiryNoticed = sessionStorage.getItem(studioDraftReauthKey) === '1'
    if (ownerScope || accountScope) sessionStorage.setItem(studioDraftReauthKey, '1')
    for (const key of keys) {
      if (key.startsWith(studioDraftGuestPrefix)) {
        if (ownerScope && !expiryNoticed) {
          const suffix = key.slice(studioDraftGuestPrefix.length)
          if (suffix) {
            const ownerKey = `${studioDraftPrefix}${ownerScope}:${suffix}`
            const existing = sessionStorage.getItem(ownerKey)
            const guestValue = sessionStorage.getItem(key)
            if (!existing && guestValue) {
              sessionStorage.setItem(ownerKey, guestValue)
            }
          }
          sessionStorage.removeItem(key)
        } else if (!ownerScope && accountScope && !expiryNoticed) {
          const suffix = key.slice(studioDraftGuestPrefix.length)
          if (suffix) {
            const heldKey = `${studioDraftHeldPrefix}${suffix}`
            const existing = sessionStorage.getItem(heldKey)
            const guestValue = sessionStorage.getItem(key)
            if (!existing && guestValue) {
              sessionStorage.setItem(heldKey, guestValue)
            }
          }
          sessionStorage.removeItem(key)
        }
        continue
      }
      if (key === studioDraftReauthKey || key === studioDraftOwnerKey || key === studioDraftAccountKey) continue
      if (ownerScope && key.startsWith(`${studioDraftPrefix}${ownerScope}:`)) continue
      if (accountScope && key.startsWith(studioDraftHeldPrefix)) continue
      sessionStorage.removeItem(key)
    }
  } catch { /* Optional storage. */ }
}

/**
 * Reconciles tab-local drafts immediately once an authenticated Commerce account scope
 * (`accountId:scopeVersion`) is known, without waiting for `/studio` to mount.
 * Account switches delete all prior owner drafts immediately while preserving guest drafts
 * written after expiry so they migrate once into the newly signed-in account.
 */
export function reconcileAccountDrafts(accountScope: string | null | undefined): {
  readonly switchedAccount: boolean
  readonly restoredSameAccount: boolean
} {
  try {
    if (typeof sessionStorage === 'undefined' || !accountScope || !accountScope.trim()) {
      return { switchedAccount: false, restoredSameAccount: false }
    }
    const normalized = accountScope.trim()
    const prevAccount = sessionStorage.getItem(studioDraftAccountKey)
    const wasReauth = sessionStorage.getItem(studioDraftReauthKey) === '1'
    const switchedAccount = Boolean(prevAccount && prevAccount !== normalized)
    if (switchedAccount) {
      const keys: string[] = []
      for (let i = 0; i < sessionStorage.length; i += 1) {
        const key = sessionStorage.key(i)
        if (key?.startsWith(studioDraftPrefix) && !key.startsWith(studioDraftGuestPrefix)) keys.push(key)
      }
      for (const key of keys) sessionStorage.removeItem(key)
      sessionStorage.setItem(studioDraftAccountKey, normalized)
      return { switchedAccount: true, restoredSameAccount: false }
    }
    const restoredSameAccount = Boolean(prevAccount && prevAccount === normalized && wasReauth)
    if (restoredSameAccount) {
      const heldKeys: string[] = []
      for (let i = 0; i < sessionStorage.length; i += 1) {
        const key = sessionStorage.key(i)
        if (key?.startsWith(studioDraftHeldPrefix)) heldKeys.push(key)
      }
      for (const heldKey of heldKeys) {
        const suffix = heldKey.slice(studioDraftHeldPrefix.length)
        const heldValue = sessionStorage.getItem(heldKey)
        sessionStorage.removeItem(heldKey)
        if (!suffix || !heldValue) continue
        const guestKey = `${studioDraftGuestPrefix}${suffix}`
        if (!sessionStorage.getItem(guestKey)) {
          sessionStorage.setItem(guestKey, heldValue)
        }
      }
    }
    sessionStorage.setItem(studioDraftAccountKey, normalized)
    if (prevAccount === normalized || !sessionStorage.getItem(studioDraftOwnerKey)) {
      sessionStorage.removeItem(studioDraftReauthKey)
    }
    return { switchedAccount: false, restoredSameAccount }
  } catch {
    return { switchedAccount: false, restoredSameAccount: false }
  }
}

function hasPriorDraftOwnership(): boolean {
  try {
    if (typeof sessionStorage === 'undefined') return false
    return Boolean(sessionStorage.getItem(studioDraftAccountKey) || sessionStorage.getItem(studioDraftOwnerKey))
  } catch {
    return false
  }
}

/**
 * Resolves the signed-in account identity right after sign-in when this tab holds prior
 * owner draft metadata so an account switch clears prior owner drafts immediately
 * even if the user lands on `/account` or another non-studio route.
 */
export async function reconcileSignedInAccount(signal?: AbortSignal): Promise<void> {
  if (!hasPriorDraftOwnership() || typeof fetch !== 'function') return
  try {
    const response = await fetch('/api/commerce/account', { cache: 'no-store', signal })
    if (!response.ok) return
    const data = (await response.json()) as { accountId?: unknown; scopeVersion?: unknown }
    if (typeof data?.accountId === 'string' && data.accountId.trim()) {
      const ver = typeof data.scopeVersion === 'number' && Number.isFinite(data.scopeVersion) ? data.scopeVersion : 0
      reconcileAccountDrafts(`${data.accountId.trim()}:${ver}`)
    }
  } catch {
    // Best-effort immediate check; MediaStudio still reconciles strictly on mount.
  }
}

function invalidateTab(reason: AccountChangeReason = 'reset') {
  // The studio may be unmounted on the sign-out or workspace switch page.
  try { sessionStorage.removeItem('starter.mediaDrafts') } catch { /* Optional storage. */ }
  if (reason === 'sign-in' && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('starter:studio-expiring'))
  }
  clearStudioDraftsForTransition(reason)
  window.dispatchEvent(new CustomEvent(changed, { detail: reason }))
}

// Notifications carry only the transition reason. No credentials, account IDs, emails, or drafts leave the tab.
export function announceChange(reason: AccountChangeReason = 'reset') {
  invalidateTab(reason)
  const channel = events()
  if (channel) channel.postMessage(reason)
  else {
    try { localStorage.setItem(changed, `${reason}:${crypto.randomUUID()}`) } catch { /* On resume, revalidate anyway. */ }
  }
}

export function onOtherTabChange(update: (reason: AccountChangeReason) => void) {
  const channel = events()
  const receiveMessage = (event: MessageEvent) => {
    const reason = parseAccountChangeReason(event.data)
    invalidateTab(reason)
    update(reason)
  }
  const storage = (event: StorageEvent) => {
    if (event.key !== changed) return
    const reason = parseAccountChangeReason(event.newValue)
    invalidateTab(reason)
    update(reason)
  }
  if (channel) channel.addEventListener('message', receiveMessage)
  else window.addEventListener('storage', storage)
  return () => {
    channel?.removeEventListener('message', receiveMessage)
    window.removeEventListener('storage', storage)
  }
}

export interface ActiveSpace { accountId: string; scopeVersion: number; session?: string; role: string }
export const viewKey = (space: ActiveSpace) => [space.session, space.accountId, space.scopeVersion, space.role].join(':')

// A remote revocation or team removal does not originate in this browser.
export function monitorSpace(key: string, changed: () => void) {
  let controller: AbortController | undefined
  async function check() {
    if (controller || document.visibilityState !== 'visible') return
    controller = new AbortController()
    const { signal } = controller
    try {
      const response = await fetch('/api/commerce/account', { cache: 'no-store', signal })
      if (!response.ok && response.status !== 401) return
      const next = response.ok ? viewKey(await response.json()) : ''
      if (!signal.aborted && next !== key) changed()
    } catch {
      // A network outage alone is not evidence of an account transition.
    } finally {
      controller = undefined
    }
  }
  const timer = window.setInterval(check, 15000)
  window.addEventListener('focus', check)
  return () => {
    window.clearInterval(timer)
    window.removeEventListener('focus', check)
    controller?.abort()
  }
}
