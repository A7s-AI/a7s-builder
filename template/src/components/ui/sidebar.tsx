import { PanelLeft } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ComponentProps, type ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { useAdminLocale } from '../../admin/ui/i18n'
import { Button } from './button'
import { Sheet, SheetContent, SheetTitle } from './sheet'

interface SidebarContextValue {
  collapsed: boolean
  setCollapsed: (next: boolean) => void
  toggleCollapsed: () => void
  mobileOpen: boolean
  setMobileOpen: (next: boolean) => void
}

const SidebarContext = createContext<SidebarContextValue | null>(null)

export function useSidebar(): SidebarContextValue {
  const ctx = useContext(SidebarContext)
  if (!ctx) throw new Error('useSidebar must be used within <SidebarProvider>.')
  return ctx
}

export function SidebarProvider({
  defaultCollapsed = false,
  shortcutKey = 'b',
  className,
  children,
}: {
  defaultCollapsed?: boolean
  shortcutKey?: string
  className?: string
  children: ReactNode
}) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed)
  const [mobileOpen, setMobileOpen] = useState(false)

  // Re-sync only when the explicit default prop value itself changes (e.g. saved ADMIN_SIDEBAR_DEFAULT).
  useEffect(() => {
    setCollapsed(defaultCollapsed)
  }, [defaultCollapsed])

  const handleSetCollapsed = useCallback((next: boolean) => {
    setCollapsed(next)
  }, [])

  const toggleCollapsed = useCallback(() => {
    setCollapsed(prev => !prev)
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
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
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === shortcutKey) {
        event.preventDefault()
        toggleCollapsed()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [shortcutKey, toggleCollapsed])

  const value = useMemo(
    () => ({ collapsed, setCollapsed: handleSetCollapsed, toggleCollapsed, mobileOpen, setMobileOpen }),
    [collapsed, handleSetCollapsed, mobileOpen, toggleCollapsed],
  )

  return (
    <SidebarContext.Provider value={value}>
      <div
        data-slot="sidebar-wrapper"
        data-collapsed={collapsed ? 'true' : 'false'}
        className={cn('flex min-h-dvh w-full bg-background text-foreground', className)}
      >
        {children}
      </div>
    </SidebarContext.Provider>
  )
}

export function Sidebar({
  className,
  mobileTitle = 'Navigation',
  children,
  ...props
}: ComponentProps<'aside'> & { mobileTitle?: string }) {
  const ctx = useSidebar()
  const { collapsed, mobileOpen, setMobileOpen } = ctx
  const mobileCtx = useMemo(() => ({ ...ctx, collapsed: false }), [ctx])
  return (
    <>
      <aside
        data-slot="sidebar"
        data-collapsed={collapsed ? 'true' : 'false'}
        className={cn(
          'sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground',
          'transition-[width] duration-200 ease-out md:flex',
          collapsed ? 'w-16' : 'w-60',
          className,
        )}
        {...props}
      >
        {children}
      </aside>
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="bg-sidebar p-3 text-sidebar-foreground md:hidden">
          <SheetTitle className="sr-only">{mobileTitle}</SheetTitle>
          <SidebarContext.Provider value={mobileCtx}>
            <div className="flex h-full flex-col">{children}</div>
          </SidebarContext.Provider>
        </SheetContent>
      </Sheet>
    </>
  )
}

export function SidebarHeader({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-header"
      className={cn('flex h-14 shrink-0 items-center gap-2 border-b border-sidebar-border/80 px-3', className)}
      {...props}
    />
  )
}

export function SidebarContent({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-content"
      className={cn('flex flex-1 flex-col gap-4 overflow-y-auto px-2.5 py-3', className)}
      {...props}
    />
  )
}

export function SidebarFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-footer"
      className={cn('mt-auto flex flex-col gap-1 border-t border-sidebar-border/80 p-2.5', className)}
      {...props}
    />
  )
}

export function SidebarGroup({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="sidebar-group" className={cn('flex flex-col gap-0.5', className)} {...props} />
}

export function SidebarGroupLabel({ className, ...props }: ComponentProps<'div'>) {
  const { collapsed } = useSidebar()
  if (collapsed) return null
  return (
    <div
      data-slot="sidebar-group-label"
      className={cn('px-2.5 pb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase', className)}
      {...props}
    />
  )
}

export function SidebarItem({
  active = false,
  className,
  ...props
}: ComponentProps<'button'> & { active?: boolean }) {
  const { collapsed } = useSidebar()
  return (
    <button
      type="button"
      data-slot="sidebar-item"
      data-active={active ? 'true' : 'false'}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium transition-colors',
        'outline-none focus-visible:ring-2 focus-visible:ring-ring',
        '[&_svg]:size-4 [&_svg]:shrink-0',
        active
          ? 'bg-sidebar-accent text-sidebar-accent-foreground ring-1 ring-inset ring-foreground/8 shadow-2xs'
          : 'text-muted-foreground hover:bg-sidebar-accent/65 hover:text-sidebar-foreground',
        collapsed && 'justify-center px-0',
        className,
      )}
      {...props}
    />
  )
}

export function SidebarTrigger({
  className,
  label: labelProp,
  onClick,
  ...props
}: ComponentProps<typeof Button> & { label?: string }) {
  const { locale } = useAdminLocale()
  const label = labelProp ?? (locale === 'zh' ? '切换侧边栏' : 'Toggle sidebar')
  const { toggleCollapsed, setMobileOpen, collapsed } = useSidebar()
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      aria-expanded={!collapsed}
      className={cn('text-muted-foreground hover:text-foreground', className)}
      {...props}
      onClick={event => {
        onClick?.(event)
        if (event.defaultPrevented) return
        if (typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches) {
          setMobileOpen(true)
        } else {
          toggleCollapsed()
        }
      }}
    >
      <PanelLeft className="size-4" aria-hidden="true" />
    </Button>
  )
}

export function SidebarInset({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="sidebar-inset" className={cn('flex min-w-0 flex-1 flex-col', className)} {...props} />
}
