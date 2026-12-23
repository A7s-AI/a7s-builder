import { useRouterState } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { locale, messages } from './messages.ts'
import { monitorSpace, onOtherTabChange, reconcileAccountDrafts, viewKey } from './account-events.ts'
import { getNeutralAccountCopy } from './billing/surface-mode.ts'
import { createdAtLeastV170 } from '../studio/site'
import './account.css'

// May also be installed into an older, customized shell without these build flags.
declare const __OFFICIAL_DEMO__: boolean
declare const __HOME_IS_CUSTOM__: boolean | undefined

type Balance = { space: 'personal' | 'team'; units: number }

function isStudioPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/'
  if (normalized === '/studio') return true
  return /^\/(en|zh|ja|ko|de|fr|es|pt)\/studio$/.test(normalized)
}

function isHomePath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/'
  if (normalized === '/') return true
  return /^\/(en|zh|ja|ko|de|fr|es|pt)$/.test(normalized)
}

export function shouldRenderCommerceHomeBar({
  onHomePath,
  onStudioPath,
  hasSlot,
  hasStudioShell,
  isCustomHome,
  isLegacySite = false,
}: {
  onHomePath: boolean
  onStudioPath: boolean
  hasSlot: boolean
  hasStudioShell: boolean
  isCustomHome: boolean
  isLegacySite?: boolean
}): boolean {
  if (!onHomePath && !onStudioPath) return false
  if (hasSlot) return true
  if (onStudioPath) return true
  // Legacy sites (< 1.7.0 / no createdVersion) always showed the floating
  // account link on `/` even after customizing index.tsx.
  if (isLegacySite) return true
  // On the homepage `/`, never inject a stray top white account bar when the owner
  // has replaced index.tsx (even mid-HMR before restarting `pnpm dev`).
  if (isCustomHome) return false
  return hasStudioShell
}

export function CommerceNavigation() {
  const pathname = useRouterState({ select: state => state.location.pathname })
  const onHomePath = isHomePath(pathname)
  const onStudioPath = isStudioPath(pathname)
  const onHome = onHomePath || onStudioPath
  const isCustomHome = typeof __HOME_IS_CUSTOM__ === 'boolean' && __HOME_IS_CUSTOM__
  const [language, setLanguage] = useState<ReturnType<typeof locale>>('en')
  const [balance, setBalance] = useState<Balance>()
  const [hasCredits, setHasCredits] = useState(false)
  const [visible, setVisible] = useState(false)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const [hasStudioShell, setHasStudioShell] = useState(false)

  // Live DOM observation so editing/replacing `src/routes/index.tsx` removes or mounts
  // the portal bar immediately via HMR without needing a `pnpm dev` restart.
  useEffect(() => {
    if (!onHome || (typeof __OFFICIAL_DEMO__ !== 'undefined' && __OFFICIAL_DEMO__)) {
      setSlot(null)
      setHasStudioShell(false)
      return
    }
    const syncDomMounts = () => {
      setSlot(document.getElementById('account-tools'))
      setHasStudioShell(Boolean(document.querySelector('[data-starter-studio-shell="true"]')))
    }
    syncDomMounts()
    const domObserver = new MutationObserver(syncDomMounts)
    domObserver.observe(document.body, { childList: true, subtree: true })
    return () => domObserver.disconnect()
  }, [onHome])

  const shouldShowBar = shouldRenderCommerceHomeBar({
    onHomePath,
    onStudioPath,
    hasSlot: Boolean(slot),
    hasStudioShell,
    isCustomHome,
    isLegacySite: !createdAtLeastV170,
  })

  useEffect(() => {
    if (!shouldShowBar || (typeof __OFFICIAL_DEMO__ !== 'undefined' && __OFFICIAL_DEMO__)) return
    const updateLanguage = () => setLanguage(locale(document.documentElement.lang))
    const observer = new MutationObserver(updateLanguage)
    observer.observe(document.documentElement, { attributeFilter: ['lang'] })
    updateLanguage()
    let controller: AbortController | undefined
    let stopWatching: (() => void) | undefined
    let identity: string | undefined
    // Clear the entire workspace, including pending task results and open editors.
    const reset = () => {
      controller?.abort()
      setBalance(undefined)
      location.reload()
    }
    const unsubscribe = onOtherTabChange(reset)
    const refresh = async () => {
      controller?.abort()
      controller = new AbortController()
      const options = { signal: controller.signal, cache: 'no-store' as const }
      setBalance(undefined)
      try {
        const config = await fetch('/api/commerce/status?session=1', options)
        const payload = config.ok
          ? (await config.json() as { status?: string; signedIn?: boolean; hasCredits?: boolean })
          : undefined
        const status = payload?.status
        if (options.signal.aborted) return
        setHasCredits(Boolean(payload?.hasCredits))
        setVisible(Boolean(status && ['ready', 'local', 'setup'].includes(status)))
        if (status !== 'ready' && status !== 'local') return
        if (payload?.signedIn === false) {
          if (identity !== undefined && identity !== '') return reset()
          identity = ''
          return
        }
        const account = await fetch('/api/commerce/account', options)
        if (!account.ok && account.status !== 401) return
        const space = account.ok ? await account.json() : null
        if (options.signal.aborted) return
        const next = space ? viewKey(space) : ''
        if (identity !== undefined && identity !== next) return reset()
        identity = next
        if (!space) return
        const { accountId, scopeVersion, kind } = space
        reconcileAccountDrafts(`${accountId}:${scopeVersion}`)
        stopWatching ??= monitorSpace(next, reset)
        const access = await fetch('/api/commerce/entitlements', {
          ...options, headers: { 'X-Account-Scope': `${accountId}:${scopeVersion}` },
        })
        const units = access.ok ? (await access.json()).units : undefined
        if (!options.signal.aborted && typeof units === 'number' && (units > 0 || payload?.hasCredits)) {
          setBalance({ units, space: kind })
        }
      } catch { /* Keep the account link usable if balance retrieval fails. */ }
    }
    void refresh()
    const focus = () => { if (document.visibilityState === 'visible') void refresh() }
    const restored = (event: PageTransitionEvent) => { if (event.persisted) reset() }
    window.addEventListener('pageshow', restored)
    window.addEventListener('focus', focus)
    document.addEventListener('visibilitychange', focus)
    return () => {
      controller?.abort()
      stopWatching?.()
      unsubscribe()
      window.removeEventListener('pageshow', restored)
      observer.disconnect()
      window.removeEventListener('focus', focus)
      document.removeEventListener('visibilitychange', focus)
    }
  }, [shouldShowBar])
  if (!shouldShowBar || !visible) return null
  const copy = messages[language]
  const neutral = getNeutralAccountCopy(language)
  const navLabel = !createdAtLeastV170 || hasCredits || balance ? copy.navigation : neutral.accountNav
  const link = <nav className="starter-commerce-nav" aria-label={copy.title}>
    {balance && <span>{copy[balance.space]} · {copy.credits} <strong>{new Intl.NumberFormat(language).format(balance.units)}</strong></span>}
    <a href={'/account?lang=' + language}>{navLabel} <span aria-hidden="true">↗</span></a>
  </nav>
  return slot ? createPortal(link, slot) : link
}
