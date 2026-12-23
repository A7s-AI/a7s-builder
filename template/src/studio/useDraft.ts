import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect
import {
  clearDraftValue,
  DEFAULT_DRAFT_DEBOUNCE_MS,
  draftKeyScope,
  readDraftValue,
  writeDraftValue,
} from './draft-store'

export {
  buildStudioSignInHref,
  buildStudioTopUpHref,
  clearAllStudioDrafts,
  clearDraftValue,
  clearPriorOwnerDraftsKeepGuest,
  DEFAULT_DRAFT_DEBOUNCE_MS,
  DRAFT_ACCOUNT_KEY,
  DRAFT_KEY_PREFIX,
  DRAFT_OWNER_KEY,
  DRAFT_REAUTH_KEY,
  draftKeyScope,
  draftStorageKey,
  markDraftsPendingReauth,
  migrateAllGuestDraftsOnce,
  migrateGuestDraftOnce,
  readDraftValue,
  reconcileSignedInAccountIdentity,
  reconcileSignedInDrafts,
  sanitizeStudioReturnTo,
  writeDraftValue,
  type StorageLike,
} from './draft-store'

/**
 * Tab-local, 300ms-debounced `sessionStorage` draft hook.
 * Never uploads drafts to the server and never persists to `localStorage`.
 * Flushes pending debounced edits on `pagehide` so rapid refreshes or redirects
 * to sign-in/billing never lose freshly typed text.
 */
export function useDraft(
  key: string | null,
  {
    debounceMs = DEFAULT_DRAFT_DEBOUNCE_MS,
    enabled = true,
  }: {
    readonly debounceMs?: number
    readonly enabled?: boolean
  } = {},
) {
  const activeKey = enabled ? key : null
  const [slot, setSlot] = useState<{ readonly key: string | null; readonly value: string }>(() => ({
    key: activeKey,
    value: activeKey ? readDraftValue(activeKey) : '',
  }))
  const value = slot.key === activeKey ? slot.value : activeKey ? readDraftValue(activeKey) : ''
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingWriteRef = useRef<{ key: string; value: string } | null>(null)
  const prevKeyRef = useRef<string | null>(activeKey)

  const flushPending = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    if (pendingWriteRef.current) {
      writeDraftValue(pendingWriteRef.current.key, pendingWriteRef.current.value)
      pendingWriteRef.current = null
    }
  }, [])

  // Synchronously reconcile stored draft whenever the active key (scope or kind) changes
  // so immediate user typing right after switching tabs/kinds is never overwritten by a late effect.
  useIsomorphicLayoutEffect(() => {
    if (prevKeyRef.current === activeKey) return
    const prevScope = draftKeyScope(prevKeyRef.current)
    const nextScope = draftKeyScope(activeKey)
    if (prevScope && nextScope && prevScope === nextScope) {
      // Switching task kind within the same scope: persist any freshly typed text before loading the next slot.
      flushPending()
    } else {
      // Scope changed or disabled: cancel any debounced write so it never bleeds into another scope.
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      pendingWriteRef.current = null
    }
    prevKeyRef.current = activeKey
    setSlot(prev => (prev.key === activeKey ? prev : { key: activeKey, value: activeKey ? readDraftValue(activeKey) : '' }))
  }, [activeKey, flushPending])

  // Clear in-memory value whenever an explicit account change happens in this tab.
  // For 'sign-in', flush any freshly typed guest/owner debounce first so cross-tab sign-in
  // reloads never lose the last 300ms of typing, then immediately clear in-memory text to avoid flash.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const onAccountChanged = (event: Event) => {
      const isSignIn = event instanceof CustomEvent && event.detail === 'sign-in'
      if (isSignIn) {
        flushPending()
      } else {
        if (timerRef.current !== null) {
          clearTimeout(timerRef.current)
          timerRef.current = null
        }
        pendingWriteRef.current = null
      }
      setSlot({ key: prevKeyRef.current, value: '' })
    }
    const onStudioExpiring = () => flushPending()
    const onStudioExpired = () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      pendingWriteRef.current = null
      setSlot({ key: prevKeyRef.current, value: '' })
    }
    window.addEventListener('starter:account-changed', onAccountChanged)
    window.addEventListener('starter:studio-expiring', onStudioExpiring)
    window.addEventListener('starter:studio-expired', onStudioExpired)
    return () => {
      window.removeEventListener('starter:account-changed', onAccountChanged)
      window.removeEventListener('starter:studio-expiring', onStudioExpiring)
      window.removeEventListener('starter:studio-expired', onStudioExpired)
    }
  }, [flushPending])

  // Flush pending writes on pagehide / unmount so instant reloads never drop the last 300ms of typing.
  useEffect(() => {
    if (!activeKey || typeof window === 'undefined') return
    const onPageHide = () => flushPending()
    window.addEventListener('pagehide', onPageHide)
    return () => {
      window.removeEventListener('pagehide', onPageHide)
      flushPending()
    }
  }, [activeKey, flushPending])

  const setValue = useCallback(
    (next: string) => {
      setSlot({ key: activeKey, value: next })
      if (!activeKey) return
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      pendingWriteRef.current = { key: activeKey, value: next }
      timerRef.current = setTimeout(() => {
        timerRef.current = null
        if (pendingWriteRef.current?.key === activeKey) {
          writeDraftValue(activeKey, pendingWriteRef.current.value)
          pendingWriteRef.current = null
        }
      }, debounceMs)
    },
    [activeKey, debounceMs],
  )

  const clear = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    pendingWriteRef.current = null
    setSlot({ key: activeKey, value: '' })
    if (activeKey) clearDraftValue(activeKey)
  }, [activeKey])

  return { value, setValue, clear, flush: flushPending }
}
