import { Check, ChevronUp, Copy, Minimize2, Moon, Palette, RotateCcw, Sun } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { usePublicSiteConfig } from '../kernel/public-config-context'
import { cn } from '../lib/cn'
import { officialDemo, siteTheme } from '../studio/site'
import {
  applyThemeMode,
  applyThemePreset,
  clearLocalThemePreview,
  FEATURED_THEME_PRESETS,
  normalizeMode,
  normalizePreset,
  readStoredThemePreset,
  resolveEffectiveColorScheme,
  resolveModeForPresetSwitch,
  THEME_PRESETS,
  type ThemeMode,
  type ThemePresetId,
} from '../theme'

/**
 * Floating live theme fitting-room dock.
 *
 * Hidden by default (zero DOM in both dev preview and production builds) so third-party
 * preset labels never appear on the user's product or cover bottom-right product buttons.
 * Developers can open it on demand via `?theme-dock=1` / `?themeDock=1`, `Alt+Shift+T`,
 * or explicitly setting `theme.previewDock: true` in `site.config.json`.
 * Permanently disabled for `officialDemo: true`.
 */
const DOCK_COLLAPSED_STORAGE_KEY = 'a7s.theme.dock.collapsed'

export function isThemeDockQueryEnabled(search = ''): boolean {
  if (!search) return false
  try {
    const params = new URLSearchParams(search)
    for (const key of ['theme-dock', 'themeDock']) {
      const value = params.get(key)?.trim().toLowerCase()
      if (value === '1' || value === 'true' || value === 'on') return true
    }
  } catch {
    return false
  }
  return false
}

export function shouldShowThemeDock({
  officialDemo: isOfficialDemo = false,
  sitePreviewDock = false,
  search = '',
  manualOpen = false,
}: {
  officialDemo?: boolean
  sitePreviewDock?: boolean
  search?: string
  manualOpen?: boolean
} = {}): boolean {
  if (isOfficialDemo) return false
  if (sitePreviewDock) return true
  if (manualOpen) return true
  return isThemeDockQueryEnabled(search)
}

export function ThemePreviewDock({ initialOpen = false }: { initialOpen?: boolean } = {}) {
  const canToggle = !officialDemo && (import.meta.env.DEV || siteTheme.previewDock === true)
  const publicConfig = usePublicSiteConfig()
  const avoidSupportChat = publicConfig.supportChatProvider !== 'none'
  const [mounted, setMounted] = useState(false)
  const [isAdminRoute, setIsAdminRoute] = useState(false)
  const [queryOpen, setQueryOpen] = useState(false)
  const [manualOpen, setManualOpen] = useState(initialOpen)
  const [expanded, setExpanded] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [preset, setPreset] = useState<ThemePresetId>(() => normalizePreset(siteTheme.preset, 'vercel'))
  const [scheme, setScheme] = useState<'light' | 'dark'>('light')
  const [copied, setCopied] = useState(false)

  const visible =
    mounted &&
    !isAdminRoute &&
    shouldShowThemeDock({
      officialDemo,
      sitePreviewDock: siteTheme.previewDock === true,
      search: queryOpen ? '?theme-dock=1' : '',
      manualOpen,
    })

  useEffect(() => {
    if (officialDemo) return
    setMounted(true)
    try {
      if (window.sessionStorage?.getItem(DOCK_COLLAPSED_STORAGE_KEY) === '1') {
        setCollapsed(true)
      }
    } catch {
      // sessionStorage may be unavailable in restricted contexts.
    }

    const sync = () => {
      const domPreset = document.documentElement.dataset.preset
      const fallbackPreset = normalizePreset(siteTheme.preset, 'vercel')
      const current = domPreset
        ? normalizePreset(domPreset, fallbackPreset)
        : readStoredThemePreset(fallbackPreset)
      setPreset(current)
      setScheme(resolveEffectiveColorScheme())
      setIsAdminRoute(window.location.pathname.startsWith('/admin'))
      setQueryOpen(isThemeDockQueryEnabled(window.location.search))
    }

    sync()
    const observer = new MutationObserver(sync)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-preset', 'data-theme', 'data-theme-mode'],
    })
    window.addEventListener('a7s:theme-changed', sync)
    window.addEventListener('popstate', sync)
    return () => {
      observer.disconnect()
      window.removeEventListener('a7s:theme-changed', sync)
      window.removeEventListener('popstate', sync)
    }
  }, [])

  const selectPreset = useCallback((nextId: ThemePresetId) => {
    const currentMode = normalizeMode(document.documentElement.dataset.themeMode, 'system')
    const nextMode = resolveModeForPresetSwitch(currentMode, nextId)
    applyThemePreset(nextId, { persistPreview: true })
    applyThemeMode(nextMode)
  }, [])

  useEffect(() => {
    if (!canToggle || !mounted || isAdminRoute) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }
      if (event.metaKey || event.ctrlKey) return
      const isToggleKey =
        (event.altKey && event.shiftKey && event.code === 'KeyT') ||
        (event.altKey && event.shiftKey && event.key.toLowerCase() === 't')
      if (isToggleKey) {
        event.preventDefault()
        setManualOpen(prev => {
          const next = !prev
          if (next) setCollapsed(false)
          return next
        })
        return
      }
      if (!visible) return
      const isNext = event.code === 'BracketRight' || event.key === ']'
      const isPrev = event.code === 'BracketLeft' || event.key === '['
      if (!event.altKey || (!isNext && !isPrev)) return
      event.preventDefault()
      const idx = FEATURED_THEME_PRESETS.findIndex(item => item.id === preset)
      const delta = isNext ? 1 : -1
      const nextIndex =
        idx === -1
          ? delta > 0
            ? 0
            : FEATURED_THEME_PRESETS.length - 1
          : (idx + delta + FEATURED_THEME_PRESETS.length) % FEATURED_THEME_PRESETS.length
      const next = FEATURED_THEME_PRESETS[nextIndex]
      if (next) selectPreset(next.id)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [canToggle, mounted, isAdminRoute, visible, preset, selectPreset])

  if (!visible) return null

  const activeMeta = THEME_PRESETS.find(item => item.id === preset)
  const displayLabel =
    preset === 'design-md' && siteTheme.designSlug
      ? siteTheme.designSlug
      : (activeMeta?.label ?? preset)

  const cliCommand = (() => {
    if (preset === 'design-md') {
      return siteTheme.designSlug ? `pnpm design:use ${siteTheme.designSlug}` : 'pnpm design:compile'
    }
    if (preset === 'editorial-paper') {
      return 'pnpm design:use -- --list'
    }
    const slug = FEATURED_THEME_PRESETS.find(item => item.id === preset)?.designSlug
    return slug ? `pnpm design:use ${slug}` : 'pnpm design:compile'
  })()

  function handleToggleScheme() {
    applyThemeMode(scheme === 'dark' ? 'light' : 'dark')
  }

  function handleReset() {
    const root = document.documentElement
    const serverBase = root.dataset.serverPreset || siteTheme.preset || 'vercel'
    const serverMode: ThemeMode = normalizeMode(
      root.dataset.serverMode || siteTheme.mode || 'system',
      'system',
    )
    clearLocalThemePreview()
    applyThemePreset(normalizePreset(serverBase, 'vercel'), { persistPreview: false })
    applyThemeMode(serverMode)
  }

  async function handleCopy() {
    try {
      await navigator.clipboard?.writeText(cliCommand)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  }

  function setDockCollapsed(next: boolean) {
    setCollapsed(next)
    if (next) setExpanded(false)
    try {
      if (next) window.sessionStorage?.setItem(DOCK_COLLAPSED_STORAGE_KEY, '1')
      else window.sessionStorage?.removeItem(DOCK_COLLAPSED_STORAGE_KEY)
    } catch {
      // Ignore storage failures.
    }
  }

  return (
    <aside
      aria-label="Live theme preview dock"
      className={cn(
        'fixed bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 flex flex-col gap-2 print:hidden',
        avoidSupportChat ? 'left-4 right-auto items-start' : 'right-4 items-end',
      )}
    >
      {expanded && !collapsed ? (
        <div className="w-72 max-w-[calc(100vw-2rem)] rounded-[var(--radius-card)] bg-popover/95 p-3 text-popover-foreground shadow-xl ring-1 ring-foreground/12 backdrop-blur-xl">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-foreground">DESIGN.md Live Preview</span>
            <span className="font-mono text-[10px] text-muted-foreground">Alt+[ / Alt+]</span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {FEATURED_THEME_PRESETS.map(item => {
              const selected = preset === item.id
              const swatch = item.swatches[item.signatureMode]
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => selectPreset(item.id)}
                  className={cn(
                    'flex items-center gap-2 rounded-[var(--radius-button)] px-2 py-1.5 text-left text-xs transition-colors max-sm:min-h-10',
                    selected
                      ? 'bg-primary text-primary-foreground font-medium'
                      : 'bg-muted/70 text-foreground hover:bg-accent',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="inline-flex size-4 shrink-0 items-center justify-center rounded-full ring-1 ring-foreground/20"
                    style={{ backgroundColor: swatch.bg }}
                  >
                    <span className="size-2 rounded-full" style={{ backgroundColor: swatch.primary }} />
                  </span>
                  <span className="truncate">{item.label}</span>
                </button>
              )
            })}
          </div>

          <div className="mt-2.5 flex items-center gap-1.5 border-t border-border/70 pt-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="flex min-w-0 flex-1 items-center justify-between gap-1.5 rounded-[var(--radius-button)] bg-muted/80 px-2.5 py-1.5 font-mono text-[11px] text-foreground hover:bg-accent max-sm:min-h-10"
            >
              <span className="truncate">{cliCommand}</span>
              {copied ? (
                <Check className="size-3 shrink-0 text-success-ink" aria-hidden="true" />
              ) : (
                <Copy className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              aria-label="Reset preview theme"
              title="Reset preview theme"
              onClick={handleReset}
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-[var(--radius-button)] bg-muted/80 text-muted-foreground hover:bg-accent hover:text-foreground max-sm:size-10"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}

      {collapsed ? (
        <button
          type="button"
          aria-label={`Restore theme preview dock (${displayLabel})`}
          title="Restore theme preview dock"
          onClick={() => setDockCollapsed(false)}
          className="inline-flex size-10 items-center justify-center rounded-full bg-popover/92 text-foreground shadow-lg ring-1 ring-foreground/12 backdrop-blur-xl transition-colors hover:bg-accent max-sm:size-11"
        >
          <Palette className="size-4 text-primary-ink" aria-hidden="true" />
        </button>
      ) : (
        <div className="inline-flex items-center gap-1 rounded-full bg-popover/92 p-1 text-xs text-popover-foreground shadow-lg ring-1 ring-foreground/12 backdrop-blur-xl max-sm:rounded-full">
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={expanded ? 'Collapse theme preview' : `Expand theme preview (${displayLabel})`}
            onClick={() => setExpanded(prev => !prev)}
            className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 font-medium text-foreground transition-colors hover:bg-accent max-sm:size-11 max-sm:justify-center max-sm:px-0"
          >
            <Palette className="size-3.5 text-primary-ink" aria-hidden="true" />
            <span className="hidden sm:inline">{displayLabel}</span>
            <ChevronUp
              aria-hidden="true"
              className={cn('hidden size-3.5 text-muted-foreground transition-transform sm:inline', expanded && 'rotate-180')}
            />
          </button>

          <span aria-hidden="true" className="hidden h-4 w-px bg-border sm:block" />

          <button
            type="button"
            aria-label={scheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={handleToggleScheme}
            className="hidden size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:inline-flex"
          >
            {scheme === 'dark' ? (
              <Sun className="size-3.5" aria-hidden="true" />
            ) : (
              <Moon className="size-3.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            aria-label="Minimize theme preview dock"
            title="Minimize dock"
            onClick={() => setDockCollapsed(true)}
            className="hidden size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:inline-flex"
          >
            <Minimize2 className="size-3" aria-hidden="true" />
          </button>
        </div>
      )}
    </aside>
  )
}
