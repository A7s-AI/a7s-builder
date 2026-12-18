import type { ComponentType, ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { Badge } from '../ui/badge'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from '../ui/sidebar'

export interface AppShellNavItem {
  readonly id: string
  readonly label: string
  readonly href: string
  readonly icon?: ComponentType<{ className?: string }>
  readonly badge?: number | string
  readonly badgeVariant?: 'default' | 'secondary' | 'destructive' | 'outline' | 'success' | 'warning' | 'info'
}

export interface AppShellNavGroup {
  readonly id: string
  readonly label: string
  readonly items: readonly AppShellNavItem[]
}

export interface AppShellProps {
  readonly brand: ReactNode
  readonly groups: readonly AppShellNavGroup[]
  readonly activePath: string
  readonly onNavigate: (href: string) => void
  readonly defaultCollapsed?: boolean
  readonly topbarLeft?: ReactNode
  readonly topbarRight?: ReactNode
  readonly sidebarFooter?: ReactNode
  readonly mobileTitle?: string
  readonly children: ReactNode
  readonly className?: string
  readonly contentClassName?: string
}

function isNavItemActive(activePath: string, href: string): boolean {
  const cleanActive = activePath.replace(/\/+$/, '') || '/'
  const cleanHref = href.split('?')[0]?.replace(/\/+$/, '') || '/'
  if (cleanHref === '/admin' || cleanHref === '/account') {
    return cleanActive === cleanHref
  }
  return cleanActive === cleanHref || cleanActive.startsWith(`${cleanHref}/`)
}

function ShellNavList({
  groups,
  activePath,
  onNavigate,
}: {
  groups: readonly AppShellNavGroup[]
  activePath: string
  onNavigate: (href: string) => void
}) {
  const { collapsed, setMobileOpen } = useSidebar()
  return (
    <>
      {groups.map(group => {
        if (group.items.length === 0) return null
        return (
          <SidebarGroup key={group.id}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            {group.items.map(item => {
              const active = isNavItemActive(activePath, item.href)
              const Icon = item.icon
              const hasBadge =
                item.badge !== undefined && item.badge !== null && item.badge !== 0 && item.badge !== ''
              return (
                <SidebarItem
                  key={item.id}
                  active={active}
                  title={collapsed ? item.label : undefined}
                  onClick={() => {
                    setMobileOpen(false)
                    onNavigate(item.href)
                  }}
                >
                  {Icon ? (
                    <span className="relative inline-flex shrink-0 items-center justify-center">
                      <Icon className="size-4 shrink-0" />
                      {collapsed && hasBadge ? (
                        <span
                          aria-hidden="true"
                          className={cn(
                            'absolute -right-1 -top-1 size-2 rounded-full ring-2 ring-sidebar',
                            item.badgeVariant === 'warning' ? 'bg-warning' : item.badgeVariant === 'destructive' ? 'bg-destructive' : 'bg-primary',
                          )}
                        />
                      ) : null}
                    </span>
                  ) : null}
                  {!collapsed ? (
                    <>
                      <span className="min-w-0 flex-1 truncate text-left">{item.label}</span>
                      {hasBadge ? (
                        <Badge
                          variant={item.badgeVariant ?? 'secondary'}
                          className="h-5 min-w-5 justify-center px-1.5 text-[11px] tabular-nums"
                        >
                          {item.badge}
                        </Badge>
                      ) : null}
                    </>
                  ) : null}
                </SidebarItem>
              )
            })}
          </SidebarGroup>
        )
      })}
    </>
  )
}

/**
 * Shared application chrome for Admin Console and User Account Workspace.
 * Zero domain coupling: accepts declarative nav groups, topbar slots, and sidebar footer.
 */
export function AppShell({
  brand,
  groups,
  activePath,
  onNavigate,
  defaultCollapsed = false,
  topbarLeft,
  topbarRight,
  sidebarFooter,
  mobileTitle = 'Navigation',
  children,
  className,
  contentClassName,
}: AppShellProps) {
  return (
    <SidebarProvider defaultCollapsed={defaultCollapsed} className={className}>
      <Sidebar mobileTitle={mobileTitle}>
        <SidebarHeader>{brand}</SidebarHeader>
        <SidebarContent>
          <ShellNavList groups={groups} activePath={activePath} onNavigate={onNavigate} />
        </SidebarContent>
        {sidebarFooter ? <SidebarFooter>{sidebarFooter}</SidebarFooter> : null}
      </Sidebar>

      <SidebarInset>
        <header
          data-slot="app-shell-header"
          className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border/80 bg-background/85 px-4 backdrop-blur-xl sm:px-6"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <SidebarTrigger />
            {topbarLeft}
          </div>
          {topbarRight ? <div className="flex shrink-0 items-center gap-2">{topbarRight}</div> : null}
        </header>

        <main
          data-slot="app-shell-main"
          className={cn(
            'mx-auto flex w-full max-w-[1400px] min-w-0 flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8',
            contentClassName,
          )}
        >
          {children}
        </main>
      </SidebarInset>
    </SidebarProvider>
  )
}
