import { useRouterState } from '@tanstack/react-router'
import { useEffect } from 'react'
import { safeEmbedSetting } from '../../kernel/embed-ids'
import { usePublicSiteConfig } from '../../kernel/public-config-context'
import { officialDemo, testProtection } from '../../studio/site'

declare global {
  interface Window {
    $crisp?: unknown[]
    CRISP_WEBSITE_ID?: string
    Tawk_API?: Record<string, unknown>
    Tawk_LoadStart?: Date
  }
}

/**
 * Lazy-loaded, XSS-hardened Crisp / Tawk.to live support widget.
 * - Double-validates embed IDs client-side via `safeEmbedSetting`.
 * - Automatically disabled on `/admin*`, `officialDemo`, and `testProtection`.
 * - Defers script injection until idle or first user interaction to protect LCP.
 */
export function SupportChatWidget() {
  const pathname = useRouterState({ select: state => state.location.pathname })
  const site = usePublicSiteConfig()

  const crispId = site.supportChatProvider === 'crisp' ? safeEmbedSetting('crisp', site.crispWebsiteId) : null
  const tawkId = site.supportChatProvider === 'tawk' ? safeEmbedSetting('tawk', site.tawkPropertyId) : null
  const disabled =
    officialDemo ||
    testProtection ||
    pathname.startsWith('/admin') ||
    (!crispId && !tawkId)

  useEffect(() => {
    if (disabled) return
    let injected = false
    let timerId: number | undefined

    const inject = () => {
      if (injected) return
      injected = true
      cleanupListeners()

      if (crispId && !document.getElementById('a7s-crisp-script')) {
        window.$crisp = window.$crisp ?? []
        window.CRISP_WEBSITE_ID = crispId
        const script = document.createElement('script')
        script.id = 'a7s-crisp-script'
        script.src = 'https://client.crisp.chat/l.js'
        script.async = true
        script.referrerPolicy = 'strict-origin-when-cross-origin'
        document.head.appendChild(script)
      } else if (tawkId && !document.getElementById('a7s-tawk-script')) {
        window.Tawk_API = window.Tawk_API ?? {}
        window.Tawk_LoadStart = new Date()
        const script = document.createElement('script')
        script.id = 'a7s-tawk-script'
        script.src = `https://embed.tawk.to/${tawkId}`
        script.async = true
        script.charset = 'UTF-8'
        script.crossOrigin = 'anonymous'
        script.referrerPolicy = 'strict-origin-when-cross-origin'
        document.head.appendChild(script)
      }
    }

    const cleanupListeners = () => {
      window.removeEventListener('pointerdown', inject)
      window.removeEventListener('keydown', inject)
      window.removeEventListener('scroll', inject)
      if (timerId !== undefined) window.clearTimeout(timerId)
    }

    window.addEventListener('pointerdown', inject, { passive: true, once: true })
    window.addEventListener('keydown', inject, { passive: true, once: true })
    window.addEventListener('scroll', inject, { passive: true, once: true })
    timerId = window.setTimeout(inject, 2500)

    return cleanupListeners
  }, [disabled, crispId, tawkId])

  return null
}
