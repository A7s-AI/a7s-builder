import { onlineManager, QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Outlet, useBlocker, useNavigate, useRouterState } from '@tanstack/react-router'
import {
  Activity,
  ArrowUpCircle,
  BarChart3,
  Bot,
  ChevronRight,
  Coins,
  CreditCard,
  ExternalLink,
  FileText,
  FolderTree,
  Globe,
  Home,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  ListChecks,
  Mail,
  Moon,
  Palette,
  Repeat,
  Settings,
  Shield,
  ShieldAlert,
  Sparkles,
  Sun,
  Ticket,
  Users,
} from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'
import {
  ADMIN_RECHECK_EVENT,
  ADMIN_SESSION_LOST_EVENT,
  ADMIN_STALE_WRITE_TOAST_PREFIX,
  AdminApiError,
  adminFetch,
  adminPageGuard,
  advanceAdminSessionGeneration,
  clearPrivateAdminQueries,
  discardAdminRequests,
  fetchAdminSession,
  getAdminSessionGeneration,
  hasAdminCapability,
  isPreservedAdminSessionToastId,
  navigateInternalHref,
  setAdminConfirmToken,
  type AdminSessionData,
} from '../../admin/ui/api'
import { AdminSessionContext } from '../../admin/ui/context'
import {
  AdminLocaleProvider,
  getOfflineReplyNavBlockedMessage,
  getStaleWriteDiscardedMessage,
  useAdminLocale,
  type AdminMessageKey,
} from '../../admin/ui/i18n'
import { translateRoleCode } from '../../admin/ui/labels'
import { CommandMenu, type CommandItem } from '../../components/patterns/CommandMenu'
import { avatarInitials, avatarToneClass } from '../../lib/avatar'
import { AppShell, type AppShellNavGroup, type AppShellNavItem } from '../../components/shell/AppShell'
import { BrandMark } from '../../components/site/BrandMark'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { SidebarSearchTrigger } from '../../components/ui/sidebar'
import { Skeleton } from '../../components/ui/skeleton'
import { installed } from '../../features'
import { normalizeAdminNavGroup, type AdminNavGroup } from '../../kernel/contracts'
import { collectClientAdminNavItems } from '../../kernel/client-module-registry'
import { cn } from '../../lib/cn'
import { buildPageTitle, privateRouteHead, type PageTitleKey } from '../../page-titles'
import { applyThemeMode, resolveEffectiveColorScheme } from '../../theme'

const ADMIN_ROUTE_TITLE_KEYS: Readonly<Record<string, PageTitleKey>> = {
  '/admin': 'admin.overview',
  '/admin/analytics': 'admin.analytics',
  '/admin/users': 'admin.users',
  '/admin/roles': 'admin.roles',
  '/admin/permissions': 'admin.permissions',
  '/admin/orders': 'admin.orders',
  '/admin/subscriptions': 'admin.subscriptions',
  '/admin/credits': 'admin.credits',
  '/admin/redeem': 'admin.redeem',
  '/admin/reviews': 'admin.reviews',
  '/admin/posts': 'admin.posts',
  '/admin/categories': 'admin.categories',
  '/admin/waitlist': 'admin.waitlist',
  '/admin/tickets': 'admin.tickets',
  '/admin/media-jobs': 'admin.mediaJobs',
  '/admin/agents': 'admin.agents',
  '/admin/audit': 'admin.audit',
  '/admin/settings': 'admin.settings',
  '/admin/updates': 'admin.updates',
}

export const Route = createFileRoute('/admin')({
  beforeLoad: ({ preload, location }) => {
    if (!preload && typeof window !== 'undefined') return adminPageGuard.check?.(location.pathname)
  },
  head: ({ match }) => privateRouteHead('admin.root', match),
  component: AdminLayoutWrapper,
})

interface StaticNavDef {
  readonly id: string
  readonly group: AdminNavGroup
  readonly labelKey: AdminMessageKey
  readonly keywords: readonly string[]
  readonly href: string
  readonly icon: ComponentType<{ className?: string }>
  readonly capability: string
  readonly anyCapability?: readonly string[]
  readonly requireModule?: string
  readonly requirePersist?: boolean
  readonly humanOnly?: boolean
  readonly badgeKey?: 'pendingReviews' | 'openTickets' | 'failedMediaJobs' | 'pendingApprovals'
}

const BUILTIN_NAV_ITEMS: readonly StaticNavDef[] = [
  { id: 'overview', group: 'insights', labelKey: 'nav.overview', keywords: ['dashboard', 'kpi', 'funnel', '总览', '漏斗'], href: '/admin', icon: LayoutDashboard, capability: 'admin.analytics.read' },
  { id: 'analytics', group: 'insights', labelKey: 'nav.analytics', keywords: ['a7s', 'traffic', 'ai', 'visitors', '行为', '流量'], href: '/admin/analytics', icon: BarChart3, capability: 'admin.analytics.read' },
  { id: 'users', group: 'users', labelKey: 'nav.users', keywords: ['accounts', 'customers', '360', '用户', '账号'], href: '/admin/users', icon: Users, capability: 'admin.users.read', requireModule: 'commerce' },
  { id: 'roles', group: 'users', labelKey: 'nav.roles', keywords: ['rbac', 'access', 'matrix', '角色', '权限矩阵'], href: '/admin/roles', icon: Shield, capability: 'admin.rbac.read' },
  { id: 'permissions', group: 'users', labelKey: 'nav.permissions', keywords: ['rbac', 'capability', '权限码'], href: '/admin/permissions', icon: KeyRound, capability: 'admin.rbac.read' },
  { id: 'orders', group: 'billing', labelKey: 'nav.orders', keywords: ['payments', 'refund', 'waffo', 'dodo', 'stripe', '订单', '退款'], href: '/admin/orders', icon: CreditCard, capability: 'admin.orders.read', requireModule: 'commerce' },
  { id: 'subscriptions', group: 'billing', labelKey: 'nav.subscriptions', keywords: ['recurring', 'plan', '订阅', '套餐'], href: '/admin/subscriptions', icon: Repeat, capability: 'admin.subscriptions.read', requireModule: 'commerce' },
  { id: 'credits', group: 'billing', labelKey: 'nav.credits', keywords: ['ledger', 'balance', '积分', '流水'], href: '/admin/credits', icon: Coins, capability: 'admin.credits.read', requireModule: 'commerce' },
  { id: 'redeem', group: 'billing', labelKey: 'nav.redeem', keywords: ['promo', 'voucher', 'gift', 'code', '兑换码', '礼品卡'], href: '/admin/redeem', icon: Ticket, capability: 'admin.redeem.read', requireModule: 'commerce' },
  { id: 'reviews', group: 'billing', labelKey: 'nav.reviews', keywords: ['cas', 'dispute', 'conflict', '复核', '异常'], href: '/admin/reviews', icon: ShieldAlert, capability: 'admin.reviews.read', requireModule: 'commerce', badgeKey: 'pendingReviews' },
  { id: 'posts', group: 'content', labelKey: 'nav.posts', keywords: ['blog', 'markdown', 'cms', '博客', '文章'], href: '/admin/posts', icon: FileText, capability: 'admin.blog.read', requireModule: 'marketing' },
  { id: 'categories', group: 'content', labelKey: 'nav.categories', keywords: ['taxonomy', 'blog', '分类'], href: '/admin/categories', icon: FolderTree, capability: 'admin.blog.read', requireModule: 'marketing' },
  { id: 'waitlist', group: 'content', labelKey: 'nav.waitlist', keywords: ['leads', 'csv', '候补', '线索'], href: '/admin/waitlist', icon: Mail, capability: 'admin.waitlist.read', requireModule: 'marketing' },
  { id: 'tickets', group: 'content', labelKey: 'nav.tickets', keywords: ['support', 'help', 'inbox', '工单', '客服'], href: '/admin/tickets', icon: LifeBuoy, capability: 'admin.tickets.read', requireModule: 'commerce', badgeKey: 'openTickets' },
  { id: 'media-jobs', group: 'content', labelKey: 'nav.media-jobs', keywords: ['ai', 'render', 'queue', 'video', '任务', '媒体'], href: '/admin/media-jobs', icon: Sparkles, capability: 'admin.media.read', requireModule: 'media', badgeKey: 'failedMediaJobs' },
  {
    id: 'agents',
    group: 'system',
    labelKey: 'nav.agents',
    keywords: ['mcp', 'approvals', 'keys', 'agent', '审批'],
    href: '/admin/agents',
    icon: Bot,
    capability: 'admin.agents.manage',
    anyCapability: ['admin.agents.manage', 'admin.approvals.decide'],
    requireModule: 'commerce',
    requirePersist: true,
    humanOnly: true,
    badgeKey: 'pendingApprovals',
  },
  { id: 'audit', group: 'system', labelKey: 'nav.audit', keywords: ['logs', 'history', 'immutable', '审计'], href: '/admin/audit', icon: ListChecks, capability: 'admin.audit.read', requireModule: 'commerce' },
  { id: 'settings', group: 'system', labelKey: 'nav.settings', keywords: ['config', 'theme', 'design', '设置', '配置', '主题'], href: '/admin/settings', icon: Settings, capability: 'admin.settings.read' },
  { id: 'updates', group: 'system', labelKey: 'nav.updates', keywords: ['release', 'upgrade', 'version', '更新', '版本'], href: '/admin/updates', icon: ArrowUpCircle, capability: 'admin.system.read' },
]

const GROUP_META: ReadonlyArray<{
  id: AdminNavGroup
  labelKey: AdminMessageKey
  collapsible?: boolean
  defaultOpen?: boolean
}> = [
  { id: 'insights', labelKey: 'group.insights' },
  { id: 'users', labelKey: 'group.users', collapsible: true, defaultOpen: false },
  { id: 'billing', labelKey: 'group.billing' },
  { id: 'content', labelKey: 'group.content', collapsible: true, defaultOpen: false },
  { id: 'system', labelKey: 'group.system' },
]

const SETTINGS_QUICK_JUMPS: ReadonlyArray<{
  readonly id: string
  readonly en: string
  readonly zh: string
  readonly keywords: readonly string[]
}> = [
  { id: 'general', en: 'Settings · General & Brand', zh: '设置 · 常规与品牌', keywords: ['brand', 'logo', 'locale', '品牌', '标题'] },
  { id: 'appearance', en: 'Settings · Appearance & DESIGN.md', zh: '设置 · 外观与主题画廊', keywords: ['theme', 'design', 'preset', 'vercel', 'apple', 'claude', '主题', '外观', '皮肤'] },
  { id: 'analytics', en: 'Settings · A7s Analytics', zh: '设置 · A7s 行为分析', keywords: ['a7s', 'ga4', 'tracking', '统计', '分析'] },
  { id: 'auth', en: 'Settings · Authentication & Access', zh: '设置 · 认证与登录', keywords: ['google', 'oauth', 'password', 'turnstile', '登录', '认证'] },
  { id: 'payments', en: 'Settings · Payments & Catalog', zh: '设置 · 支付与商品目录', keywords: ['waffo', 'dodo', 'stripe', 'catalog', 'redeem', '支付', '收款'] },
  { id: 'mail', en: 'Settings · Transactional Email', zh: '设置 · 事务邮件与预览', keywords: ['email', 'resend', 'smtp', 'cloudflare', '邮件'] },
  { id: 'storage_ai', en: 'Settings · Storage (R2) & AI', zh: '设置 · R2 存储与 AI 模型', keywords: ['r2', 'bf16', 'evolink', 'openrouter', 'ai', '存储', '模型'] },
  { id: 'support_widget', en: 'Settings · Support & Chat Widget', zh: '设置 · 客服与浮窗', keywords: ['crisp', 'tawk', 'chat', 'ticket', '客服', '浮窗'] },
  { id: 'ops_notify', en: 'Settings · Team & Webhook Alerts', zh: '设置 · 运营通知机器人', keywords: ['telegram', 'feishu', 'wecom', 'webhook', '飞书', '企微', '通知'] },
  { id: 'custom_kv', en: 'Settings · Feature Flags & Custom Config', zh: '设置 · 自定义 KV 与绑定', keywords: ['kv', 'flags', 'bindings', '自定义'] },
]

function buildNavGroups(
  session: AdminSessionData | undefined,
  t: (key: AdminMessageKey) => string,
): AppShellNavGroup[] {
  const installedSet = new Set(session?.installedModules ?? [])
  const hasModule = (mod?: string) => !mod || installedSet.has(mod) || installed(mod)
  const pluginItems = collectClientAdminNavItems()

  return GROUP_META.map(groupMeta => {
    const items: AppShellNavItem[] = []
    for (const def of BUILTIN_NAV_ITEMS) {
      if (def.group !== groupMeta.id) continue
      if (!hasModule(def.requireModule)) continue
      if (def.requirePersist && (!session?.canPersist || session?.humanControlPlaneEnabled === false)) continue
      if (def.humanOnly && session?.principal.kind === 'admin_agent') continue
      if (!canOpen(session, def)) continue
      const badgeVal = def.badgeKey ? session?.badges[def.badgeKey] : undefined
      items.push({
        id: def.id,
        label: t(def.labelKey),
        href: def.href,
        icon: def.icon,
        badge: badgeVal && badgeVal > 0 ? badgeVal : undefined,
        badgeStyle: def.badgeKey ? 'pill' : undefined,
        badgeVariant:
          def.badgeKey === 'pendingReviews' ||
          def.badgeKey === 'failedMediaJobs' ||
          def.badgeKey === 'pendingApprovals'
            ? 'destructive'
            : def.badgeKey === 'openTickets'
              ? 'warning'
              : 'secondary',
      })
    }
    for (const ext of pluginItems) {
      if (normalizeAdminNavGroup(ext.group) !== groupMeta.id) continue
      if (ext.permission && !hasAdminCapability(session, ext.permission)) continue
      if (items.some(i => i.href === ext.to)) continue
      items.push({
        id: `plugin-${ext.id}`,
        label: ext.label,
        href: ext.to,
        icon: Activity,
      })
    }
    return {
      id: groupMeta.id,
      label: t(groupMeta.labelKey),
      items,
      collapsible: groupMeta.collapsible,
      defaultOpen: groupMeta.defaultOpen,
    }
  }).filter(group => group.items.length > 0)
}

function resolveBreadcrumbs(
  pathname: string,
  navGroups: readonly AppShellNavGroup[],
  t: (key: AdminMessageKey) => string,
): Array<{ label: string; href?: string }> {
  const clean = pathname.replace(/\/+$/, '') || '/admin'
  if (clean.startsWith('/admin/users/') && clean.length > '/admin/users/'.length) {
    const userId = decodeURIComponent(clean.slice('/admin/users/'.length))
    return [
      { label: t('group.users') },
      { label: t('nav.users'), href: '/admin/users' },
      { label: userId.length > 18 ? `${userId.slice(0, 12)}…` : userId },
    ]
  }
  for (const group of navGroups) {
    for (const item of group.items) {
      if (item.href === clean) {
        return [{ label: group.label }, { label: item.label }]
      }
    }
  }
  return [{ label: t('adminConsole') }]
}

function canOpen(session: AdminSessionData | undefined, page: StaticNavDef) {
  return page.anyCapability
    ? page.anyCapability.some(cap => hasAdminCapability(session, cap))
    : hasAdminCapability(session, page.capability)
}

const sessionCheckInterval = 55_000

function sessionScope(revision: number, session?: AdminSessionData) {
  const principal = session?.principal
  return JSON.stringify([
    revision, session?.environment, principal?.actorId, principal?.userId, principal?.kind,
    principal?.isEnvOwner, principal?.roles, principal?.capabilities, session?.operations,
    session?.canPersist, session?.agentControlPlaneEnabled, session?.humanControlPlaneEnabled,
  ])
}

// The mutation owns the message. The layout only tracks permission to resume it.
interface ReplyCheck {
  readonly discarded: (count: number) => void
  resume?: (allowed: boolean) => void
}

class SessionUnavailable extends Error {
  readonly offline = !onlineManager.isOnline()
  readonly delay: number
  readonly retryAt: number

  constructor(previous: unknown, cause: unknown) {
    super('Admin session unavailable')
    this.delay = previous instanceof SessionUnavailable && !(previous.offline && !this.offline)
      ? Math.min(30_000, previous.delay * 2) : 1000
    const hint = cause instanceof AdminApiError ? cause.retryAfter?.trim() : undefined
    const now = Date.now()
    const wait = hint && /^\d+$/.test(hint) ? Number(hint) * 1000 : Date.parse(hint ?? '') - now
    this.retryAt = now + Math.min(sessionCheckInterval, Math.max(this.delay, wait || 0))
  }
}

function AdminLayoutWrapper() {
  // Never reuse a session from a previous visit to the admin routes.
  const [sessions] = useState(() => new QueryClient())
  const [revision, setRevision] = useState(0)
  const [suspended, setSuspended] = useState(false)
  // Read the committed match with its outlet. The pending URL changes before
  // the guard completes and the resolved location changes after the first paint.
  const pathname = useRouterState({ select: state => state.matches.at(-1)?.pathname })
  const sessionQuery = useQuery({
    queryKey: ['admin-session', revision],
    queryFn: async ({ signal, queryKey }) => {
      try {
        return await fetchAdminSession(signal)
      } catch (error) {
        signal.throwIfAborted()
        if (error instanceof AdminApiError && (error.status === 401 || error.status === 403)) return null
        // A refetch error retains only this revision's last verified data.
        throw new SessionUnavailable(sessions.getQueryState(queryKey)?.error, error)
      }
    },
    enabled: !suspended,
    networkMode: 'always',
    refetchOnWindowFocus: false,
    staleTime: 60_000,
    retry: false,
    gcTime: 0,
  }, sessions)

  // Share checks between focus and visibility events. Keep one deadline for both
  // and navigation. Account changes discard this query and its deadline.
  const checkSession = useCallback((replace: boolean, reconnect = false) => sessions.refetchQueries({
    type: 'active',
    predicate: ({ state }) => reconnect || !(state.error instanceof SessionUnavailable && state.error.retryAt > Date.now()),
  }, { cancelRefetch: replace }), [sessions])
  const recheck = useCallback(() => checkSession(false), [checkSession])

  const { error, data } = sessionQuery
  useEffect(() => {
    if (suspended || !data || !(error instanceof SessionUnavailable)) return
    const timer = window.setTimeout(() => {
      if (sessions.getQueryState(['admin-session', revision])?.error === error) void recheck()
    }, Math.max(0, error.retryAt - Date.now()) + 1)
    return () => window.clearTimeout(timer)
  }, [data, error, recheck, revision, sessions, suspended])

  const siteDefaultLocaleRef = useRef<string | null | undefined>(undefined)
  siteDefaultLocaleRef.current = sessionQuery.data?.site?.defaultLocale

  const isolatePreviousSessionWrites = useCallback((fallbackLocale?: string | null) => {
    const abandoned = advanceAdminSessionGeneration()
    for (const active of toast.getToasts()) {
      if ('dismiss' in active && active.dismiss) continue
      if (isPreservedAdminSessionToastId(active.id)) continue
      toast.dismiss(active.id)
    }
    if (abandoned > 0) {
      toast.warning(getStaleWriteDiscardedMessage(abandoned, fallbackLocale ?? siteDefaultLocaleRef.current), {
        id: `${ADMIN_STALE_WRITE_TOAST_PREFIX}${getAdminSessionGeneration()}`,
      })
    }
  }, [])

  useLayoutEffect(() => {
    const changed = 'starter:account-changed'
    const invalidate = () => {
      isolatePreviousSessionWrites()
      sessions.clear()
      setRevision(value => value + 1)
    }
    const interval = window.setInterval(recheck, sessionCheckInterval)
    const suspend = () => {
      setSuspended(true)
      invalidate()
    }
    const resume = () => setSuspended(false)
    // A tab switch keeps the live workspace and its account-change listeners.
    // Only pagehide suspends the document for history navigation.
    const visibility = () => {
      if (!document.hidden) recheck()
    }
    const storage = (event: StorageEvent) => {
      if (event.key === changed) invalidate()
    }
    const bus = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(changed)
    bus?.addEventListener('message', invalidate)
    window.addEventListener(changed, invalidate)
    window.addEventListener('storage', storage)
    window.addEventListener(ADMIN_SESSION_LOST_EVENT, invalidate)
    window.addEventListener(ADMIN_RECHECK_EVENT, recheck)
    window.addEventListener('focus', recheck)
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', suspend)
    window.addEventListener('pageshow', resume)
    return () => {
      window.clearInterval(interval)
      bus?.close()
      window.removeEventListener(changed, invalidate)
      window.removeEventListener('storage', storage)
      window.removeEventListener(ADMIN_SESSION_LOST_EVENT, invalidate)
      window.removeEventListener(ADMIN_RECHECK_EVENT, recheck)
      window.removeEventListener('focus', recheck)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', suspend)
      window.removeEventListener('pageshow', resume)
      sessions.clear()
    }
  }, [isolatePreviousSessionWrites, sessions, recheck])

  // A temporary failure may keep an already open page, never authorize a new one.
  const [verifiedPage, setVerifiedPage] = useState<string>()
  const session = sessionQuery.data ?? undefined
  const scope = sessionScope(revision, session)

  // Own the private client above the keyed subtree. Replacing the scope also
  // discards portals and local inputs, while badge and token updates keep them.
  const parent = useQueryClient()
  const hadSession = Boolean(session)
  const workspace = useMemo(() => ({
    scope,
    hadSession,
    generation: getAdminSessionGeneration(),
    client: new QueryClient({ defaultOptions: parent.getDefaultOptions() }),
    replies: new Set<ReplyCheck>(),
    ticketDrafts: new Map<string, string>(),
    reconnecting: false,
  }), [hadSession, parent, scope])
  const queuedReplyCountRef = useRef(0)
  const [hasQueuedReplies, setHasQueuedReplies] = useState(false)
  const syncQueuedReplies = useCallback((count: number) => {
    queuedReplyCountRef.current = count
    setHasQueuedReplies(count > 0)
  }, [])

  // Block in-app route transitions only while queued replies exist so normal navigation
  // stays identical to v1.5.0 when the queue is empty, and lazy chunks cannot fail offline.
  useBlocker({
    disabled: !hasQueuedReplies,
    shouldBlockFn: ({ current, next }) => {
      if (queuedReplyCountRef.current <= 0 || onlineManager.isOnline()) return false
      if (current.pathname === next.pathname) return false
      toast.warning(getOfflineReplyNavBlockedMessage(session?.site?.defaultLocale), {
        id: 'a7s-offline-reply-nav-blocked',
      })
      return true
    },
    withResolver: false,
    enableBeforeUnload: () => queuedReplyCountRef.current > 0,
  })

  const { isSuccess, isFetching, dataUpdatedAt } = sessionQuery
  const blocked = sessionQuery.isError && (!data || verifiedPage !== pathname)
  useLayoutEffect(() => {
    // During a refetch the previous value is still a success. Check the
    // live query too, since the route can commit before its observer updates.
    const state = sessions.getQueryState(['admin-session', revision])
    if (isSuccess && !isFetching && data && state?.status === 'success' &&
      state.fetchStatus === 'idle' && state.data === data && state.dataUpdatedAt === dataUpdatedAt) {
      adminPageGuard.pending = undefined
      setVerifiedPage(pathname)
      // A temporary failure leaves the mutation waiting for the ordinary
      // session retry. Only this exact workspace can release it.
      if (onlineManager.isOnline()) {
        workspace.reconnecting = false
        for (const reply of workspace.replies) {
          if (!reply.resume) continue
          workspace.replies.delete(reply)
          syncQueuedReplies(workspace.replies.size)
          reply.resume(true)
        }
      }
    } else if (!data || verifiedPage !== pathname) {
      setVerifiedPage(undefined)
    }
  }, [data, dataUpdatedAt, isFetching, isSuccess, pathname, revision, sessions, syncQueuedReplies, verifiedPage, workspace])

  useLayoutEffect(() => {
    const current = () => sessions.getQueryState<AdminSessionData | null>(['admin-session', revision])
    const matches = () => {
      const state = current()
      return state?.status === 'success' && !!state.data && sessionScope(revision, state.data) === scope
    }
    adminPageGuard.check = next => {
      if (next === pathname) return
      // Only a successful response advances dataUpdatedAt. A retry, an
      // unresolved check or a clock reversal keeps the blocking guard.
      const state = current()
      const age = Date.now() - (state?.dataUpdatedAt ?? 0)
      const recent = !suspended && matches() && state?.fetchStatus === 'idle' &&
        age >= 0 && age < sessionCheckInterval
      // A new navigation must not inherit a response started on an older page.
      const check = checkSession(true)
      // Keep retries behind the same barrier until a successful verification,
      // even if the navigation request has already failed.
      adminPageGuard.pending = check.then(matches)
      if (!recent) return check
    }
    // A paused mutation starts here only when the network comes back.
    // Replace any pre-disconnect request, even during a long retry delay.
    // The browser event and the paused mutation can resume in either order.
    const disconnect = () => { workspace.reconnecting = false }
    const reconnect = () => {
      if (workspace.reconnecting || !Array.from(workspace.replies).some(reply => reply.resume)) return
      workspace.reconnecting = true
      void checkSession(true, true)
    }
    window.addEventListener('offline', disconnect)
    window.addEventListener('online', reconnect)
    adminPageGuard.ticketDrafts = workspace.ticketDrafts
    adminPageGuard.queueReply = (client, discarded) => {
      if (client !== workspace.client || suspended || !current()?.data) return
      const reply: ReplyCheck = { discarded }
      workspace.replies.add(reply)
      syncQueuedReplies(workspace.replies.size)
      return () => new Promise<boolean>(resolve => {
        if (!workspace.replies.has(reply) || !current()?.data) return resolve(false)
        reply.resume = resolve
        reconnect()
      })
    }
    return () => {
      window.removeEventListener('offline', disconnect)
      window.removeEventListener('online', reconnect)
      adminPageGuard.check = undefined
      adminPageGuard.queueReply = undefined
      if (adminPageGuard.ticketDrafts === workspace.ticketDrafts) adminPageGuard.ticketDrafts = undefined
    }
  }, [checkSession, pathname, revision, scope, sessions, suspended, syncQueuedReplies, workspace])

  useLayoutEffect(() => () => {
    if (workspace.hadSession && workspace.generation === getAdminSessionGeneration()) {
      isolatePreviousSessionWrites()
    } else {
      discardAdminRequests()
    }
    workspace.ticketDrafts.clear()
    if (workspace.replies.size) {
      const [first] = workspace.replies
      first.discarded(workspace.replies.size)
      for (const reply of workspace.replies) reply.resume?.(false)
      workspace.replies.clear()
    }
    syncQueuedReplies(0)
    workspace.client.clear()
  }, [isolatePreviousSessionWrites, syncQueuedReplies, workspace])
  useLayoutEffect(() => {
    if (!blocked) return
    discardAdminRequests()
    adminPageGuard.pending = Promise.resolve(false)
    void clearPrivateAdminQueries(workspace.client)
  }, [blocked, workspace])
  const token = blocked ? null : session?.confirmToken ?? null
  useLayoutEffect(() => { setAdminConfirmToken(token) })
  if (suspended) return null
  return (
    <QueryClientProvider key={workspace.scope} client={workspace.client}>
      <AdminLocaleProvider defaultLocale={session?.site?.defaultLocale}>
        <AdminLayoutInner key={blocked ? 'blocked' : 'active'} sessionQuery={sessionQuery} blocked={blocked} recheck={recheck} />
      </AdminLocaleProvider>
    </QueryClientProvider>
  )
}

function AdminLayoutInner({
  sessionQuery, blocked, recheck,
}: {
  sessionQuery: ReturnType<typeof useQuery<AdminSessionData | null>>
  blocked: boolean
  recheck: () => Promise<void>
}) {
  const navigate = useNavigate()
  const pathname = useRouterState({ select: state => state.location.pathname })
  const { locale, setLocale, t } = useAdminLocale()

  const [commandOpen, setCommandOpen] = useState(false)
  const [commandQuery, setCommandQuery] = useState('')
  const [debouncedCmdQuery, setDebouncedCmdQuery] = useState('')
  const [isDark, setIsDark] = useState<boolean>(false)

  // Synchronize topbar light/dark icon on mount and whenever theme changes (fixes dark-mode Moon inversion).
  useEffect(() => {
    const sync = () => setIsDark(resolveEffectiveColorScheme() === 'dark')
    sync()
    window.addEventListener('a7s:theme-changed', sync)
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    mq?.addEventListener?.('change', sync)
    return () => {
      window.removeEventListener('a7s:theme-changed', sync)
      mq?.removeEventListener?.('change', sync)
    }
  }, [])

  useEffect(() => {
    const cleanPath = pathname.replace(/\/+$/, '') || '/admin'
    const key: PageTitleKey =
      cleanPath.startsWith('/admin/users/') && cleanPath.length > '/admin/users/'.length
        ? 'admin.userDetail'
        : (ADMIN_ROUTE_TITLE_KEYS[cleanPath] ?? 'admin.root')
    document.title = buildPageTitle(key, locale, sessionQuery.data?.site?.brandName?.trim() || undefined)
  }, [locale, pathname, sessionQuery.data?.site?.brandName])

  // Debounce live ⌘K user & order search
  useEffect(() => {
    const trimmed = commandQuery.trim()
    if (!commandOpen || trimmed.length < 2) {
      setDebouncedCmdQuery('')
      return
    }
    const timer = window.setTimeout(() => setDebouncedCmdQuery(trimmed), 240)
    return () => window.clearTimeout(timer)
  }, [commandOpen, commandQuery])

  const session = sessionQuery.data ?? undefined
  const canSearchUsers = Boolean(session?.canPersist && session?.environment && hasAdminCapability(session, 'admin.users.read'))
  const canSearchOrders = Boolean(session?.canPersist && session?.environment && hasAdminCapability(session, 'admin.orders.read'))

  const actorId = session?.principal.actorId

  const liveSearchQuery = useQuery({
    queryKey: ['admin-cmd-search', debouncedCmdQuery, canSearchUsers, canSearchOrders, actorId],
    enabled: commandOpen && debouncedCmdQuery.length >= 2 && (canSearchUsers || canSearchOrders),
    staleTime: 15_000,
    queryFn: async () => {
      const [usersRes, ordersRes] = await Promise.all([
        canSearchUsers
          ? adminFetch<{ items: Array<{ userId: string; displayName: string | null; status: string }> }>('/api/admin/users', {
              query: { page: 1, pageSize: 5, search: debouncedCmdQuery },
            }).catch(() => ({ items: [] }))
          : Promise.resolve({ items: [] }),
        canSearchOrders
          ? adminFetch<{ items: Array<{ id: string; sku: string; provider: string; status: string }> }>('/api/admin/orders', {
              query: { page: 1, pageSize: 5, search: debouncedCmdQuery },
            }).catch(() => ({ items: [] }))
          : Promise.resolve({ items: [] }),
      ])
      return { users: usersRes.items, orders: ordersRes.items }
    },
  })

  const navGroups = useMemo(() => buildNavGroups(session, t), [session, t])
  const breadcrumbs = useMemo(() => resolveBreadcrumbs(pathname, navGroups, t), [pathname, navGroups, t])

  const commandItems = useMemo<CommandItem[]>(() => {
    const out: CommandItem[] = []

    // Live matched users & orders first when searching
    for (const u of liveSearchQuery.data?.users ?? []) {
      out.push({
        id: `live-user-${u.userId}`,
        label: u.displayName || u.userId,
        subtitle: `${u.userId} · ${u.status}`,
        group: t('liveSearchUsers'),
        icon: Users,
        alwaysShow: true,
        onSelect: () => void navigate({ to: '/admin/users/$id', params: { id: u.userId } }),
      })
    }
    for (const o of liveSearchQuery.data?.orders ?? []) {
      out.push({
        id: `live-order-${o.id}`,
        label: `${o.sku} (${o.provider})`,
        subtitle: `${o.id} · ${o.status}`,
        group: t('liveSearchOrders'),
        icon: CreditCard,
        alwaysShow: true,
        onSelect: () => navigateInternalHref(navigate, `/admin/orders?order=${encodeURIComponent(o.id)}`),
      })
    }

    // Navigation items
    const navById = new Map(BUILTIN_NAV_ITEMS.map(item => [item.id, item]))
    for (const group of navGroups) {
      for (const item of group.items) {
        const def = navById.get(item.id)
        out.push({
          id: item.id,
          label: item.label,
          group: group.label,
          keywords: def?.keywords,
          icon: item.icon,
          onSelect: () => navigateInternalHref(navigate, item.href),
        })
      }
    }

    // 10 Settings groups quick-jump
    if (hasAdminCapability(session, 'admin.settings.read')) {
      for (const grp of SETTINGS_QUICK_JUMPS) {
        out.push({
          id: `settings-${grp.id}`,
          label: locale === 'zh' ? grp.zh : grp.en,
          group: t('settingsGroups'),
          keywords: [grp.id, grp.en, grp.zh, ...grp.keywords],
          icon: grp.id === 'appearance' ? Palette : Settings,
          onSelect: () => navigateInternalHref(navigate, `/admin/settings?group=${encodeURIComponent(grp.id)}`),
        })
      }
    }

    // Quick Actions
    out.push({
      id: 'action-toggle-theme',
      label: t('toggleDarkMode'),
      group: t('quickActions'),
      keywords: ['dark', 'light', 'theme', '暗黑', '深色', '浅色'],
      icon: isDark ? Sun : Moon,
      onSelect: () => {
        const nextDark = !isDark
        setIsDark(nextDark)
        applyThemeMode(nextDark ? 'dark' : 'light')
      },
    })
    out.push({
      id: 'action-toggle-locale',
      label: locale === 'zh' ? t('switchToEn') : t('switchToZh'),
      group: t('quickActions'),
      keywords: ['language', 'locale', 'zh', 'en', '中文', '英文', '语言'],
      icon: Globe,
      onSelect: () => setLocale(locale === 'zh' ? 'en' : 'zh'),
    })
    out.push({
      id: 'home-site',
      label: t('returnToPublicSite'),
      group: t('quickActions'),
      keywords: ['public', 'site', 'home', '前台', '首页'],
      icon: Home,
      onSelect: () => {
        window.location.href = '/'
      },
    })
    return out
  }, [isDark, liveSearchQuery.data, locale, navGroups, navigate, session, setLocale, t])

  function toggleColorScheme() {
    const nextDark = !isDark
    setIsDark(nextDark)
    applyThemeMode(nextDark ? 'dark' : 'light')
  }

  if (sessionQuery.isLoading) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-6 px-6 py-10">
        <Skeleton className="h-10 w-56" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
          {['a', 'b', 'c', 'd'].map(k => (
            <Skeleton key={k} className="h-28 rounded-[var(--radius-card)]" />
          ))}
        </div>
        <Skeleton className="h-72 rounded-[var(--radius-card)]" />
      </div>
    )
  }

  if (blocked) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 role="alert" className="text-xl font-semibold text-foreground">{t('sessionLoadFailed')}</h1>
        <Button type="button" disabled={sessionQuery.isFetching} onClick={() => void sessionQuery.refetch({ cancelRefetch: false })}>
          {t('common.retry')}
        </Button>
      </main>
    )
  }

  // Do not reopen a URL-backed detail sheet for an admin who cannot read the list.
  const section = BUILTIN_NAV_ITEMS.find(item => item.href !== '/admin' &&
    (pathname === item.href || pathname.startsWith(item.href + '/')))
  if (!session || (section && !canOpen(session, section))) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
        <div className="flex size-12 items-center justify-center rounded-[var(--radius-card)] bg-destructive/10 text-destructive-ink ring-1 ring-destructive/20">
          <ShieldAlert className="size-6" aria-hidden="true" />
        </div>
        <h1 className="font-display text-xl font-semibold tracking-tight text-foreground">
          {t('accessRequired')}
        </h1>
        <p className="text-sm leading-relaxed text-muted-foreground">{t('accessRequiredDesc')}</p>
        <div className="flex items-center gap-2 pt-2">
          <Button type="button" onClick={() => { window.location.href = '/account' }}>
            {t('signIn')}
          </Button>
          <Button type="button" variant="outline" onClick={() => { window.location.href = '/' }}>
            {t('backToSite')}
          </Button>
        </div>
      </main>
    )
  }

  const brandName = session.site?.brandName?.trim() || t('adminConsole')
  const actorLabel =
    session.principal.displayName?.trim() ||
    (session.principal.isEnvOwner ? (locale === 'zh' ? '站主' : 'Site Owner') : session.principal.roles[0] || 'Admin')
  const rawActorRole = session.principal.roles[0] || (session.principal.isEnvOwner ? 'owner' : 'admin')
  const actorRole = translateRoleCode(rawActorRole, locale)
  const actorSeed = session.principal.userId || session.principal.actorId

  return (
    <AdminSessionContext.Provider
      value={{
        session,
        refreshSession: recheck,
      }}
    >
      <AppShell
        contentClassName={sessionQuery.isError ? 'max-sm:pt-16' : undefined}
        defaultCollapsed={session.site?.sidebarDefault === 'collapsed'}
        brand={
          <button
            type="button"
            onClick={() => void navigate({ to: '/admin' })}
            className="flex min-w-0 items-center gap-2.5 text-left"
          >
            <BrandMark
              name={brandName}
              logoUrl={session.site?.brandLogoUrl ?? null}
              size="md"
              hideLabel
            />
            <div className="min-w-0">
              <span className="block truncate font-display text-sm font-semibold tracking-tight text-foreground">
                {brandName}
              </span>
              {session.site?.brandName ? (
                <span className="block truncate text-[11px] text-muted-foreground">{t('adminConsole')}</span>
              ) : null}
            </div>
          </button>
        }
        sidebarTop={
          <SidebarSearchTrigger
            label={t('quickJump')}
            onClick={() => setCommandOpen(true)}
          />
        }
        groupCollapseStorageKey="a7s:admin-sidebar-groups"
        groups={navGroups}
        activePath={pathname}
        onNavigate={href => navigateInternalHref(navigate, href)}
        mobileTitle={t('mobileNav')}
        topbarLeft={
          <div className="flex min-w-0 items-center gap-2">
            {session.environment ? (
              <Badge
                variant={session.environment === 'live' ? 'success' : 'warning'}
                className="text-[11px] uppercase"
              >
                {session.environment === 'live' ? (locale === 'zh' ? '正式环境' : 'LIVE') : (locale === 'zh' ? '测试环境' : 'TEST')}
              </Badge>
            ) : (
              <Badge variant="outline" className="text-[11px]">
                {t('readOnlyEnv')}
              </Badge>
            )}
            <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1 text-xs sm:flex">
              {breadcrumbs.map((crumb, idx) => (
                <span key={crumb.href ?? crumb.label} className="flex min-w-0 items-center gap-1">
                  {idx > 0 ? <ChevronRight className="size-3 shrink-0 text-muted-foreground/60" aria-hidden="true" /> : null}
                  {crumb.href ? (
                    <button
                      type="button"
                      onClick={() => navigateInternalHref(navigate, crumb.href!)}
                      className="truncate text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {crumb.label}
                    </button>
                  ) : (
                    <span
                      className={cn(
                        'truncate',
                        idx === breadcrumbs.length - 1 ? 'font-medium text-foreground' : 'text-muted-foreground',
                      )}
                    >
                      {crumb.label}
                    </span>
                  )}
                </span>
              ))}
            </nav>
          </div>
        }
        topbarRight={
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={t('switchLang')}
              className="h-8 gap-1 px-2 text-xs font-medium text-muted-foreground hover:text-foreground"
              onClick={() => setLocale(locale === 'zh' ? 'en' : 'zh')}
            >
              <Globe className="size-3.5" aria-hidden="true" />
              <span>{locale === 'zh' ? '中文' : 'EN'}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t('toggleTheme')}
              onClick={toggleColorScheme}
            >
              {isDark ? (
                <Sun className="size-4" aria-hidden="true" />
              ) : (
                <Moon className="size-4" aria-hidden="true" />
              )}
            </Button>
          </>
        }
        sidebarFooter={
          <div className="flex items-center justify-between gap-2 rounded-[var(--radius-card)] bg-muted/45 px-2.5 py-2 ring-1 ring-foreground/6">
            <div className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden="true"
                className={cn(
                  'flex size-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ring-1 ring-inset',
                  avatarToneClass(actorSeed),
                )}
              >
                {avatarInitials(actorLabel, actorSeed)}
              </span>
              <div className="min-w-0 leading-tight">
                <div className="truncate text-xs font-medium text-foreground">{actorLabel}</div>
                <div className="truncate text-[11px] text-muted-foreground">{actorRole}</div>
              </div>
            </div>
            <a
              href="/"
              title={t('visitSite')}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[var(--radius-button)] px-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </a>
          </div>
        }
      >
        <Outlet />
      </AppShell>

      <CommandMenu
        open={commandOpen}
        onOpenChange={setCommandOpen}
        items={commandItems}
        placeholder={t('commandPlaceholder')}
        onQueryChange={setCommandQuery}
        isSearching={liveSearchQuery.isFetching}
      />
      {sessionQuery.isError && createPortal(
        <div role="status" aria-live="polite" aria-atomic="true"
          className="pointer-events-none fixed inset-x-0 top-[calc(var(--top-banner-h,0px)+4rem)] z-[70] sm:top-2 mx-auto max-sm:mr-4 w-fit max-w-[calc(100vw-2rem)] rounded-[var(--radius-card)] bg-popover px-4 py-2 text-sm font-medium text-popover-foreground shadow-lg ring-1 ring-border">
          {t('sessionRetrying')}
        </div>,
        document.body,
      )}
    </AdminSessionContext.Provider>
  )
}
