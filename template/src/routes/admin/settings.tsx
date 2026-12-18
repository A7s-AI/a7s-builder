import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, useNavigate, useRouterState } from '@tanstack/react-router'
import {
  AlertTriangle,
  BarChart3,
  Bell,
  ChevronDown,
  ChevronUp,
  Cpu,
  CreditCard,
  Eye,
  FlaskConical,
  KeyRound,
  LifeBuoy,
  Mail,
  Palette,
  Plus,
  Save,
  Settings2,
  Sliders,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { useCallback, useMemo, useState, type ComponentType } from 'react'
import { toast } from 'sonner'
import { CUSTOM_KV_KEY_RE } from '../../admin/settings-registry'
import type { SettingTestResult, SettingsSnapshot } from '../../admin/settings-test'
import { adminFetch, hasAdminCapability } from '../../admin/ui/api'
import { useAdminSession } from '../../admin/ui/context'
import { useAdminLocale } from '../../admin/ui/i18n'
import { DirtyRouteGuard } from '../../admin/ui/dirty-guard'
import {
  localizeSettingGroupDesc,
  localizeSettingGroupLabel,
  localizeTestSpec,
} from '../../admin/ui/settings-zh'
import {
  buildMailPreviewHtml,
  MAIL_PREVIEW_KINDS,
  MAIL_PREVIEW_LOCALES,
  type MailPreviewKind,
  type MailPreviewLocale,
} from '../../admin/ui/mail-preview'
import { DesignPresetGallery } from '../../components/admin/DesignPresetGallery'
import { CopyButton } from '../../components/patterns/CopyButton'
import { SettingField } from '../../components/patterns/SettingField'
import { SettingsTestDialog } from '../../components/patterns/SettingsTestDialog'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card'
import { Input } from '../../components/ui/input'
import { NativeSelect } from '../../components/ui/native-select'
import { Skeleton } from '../../components/ui/skeleton'
import type { AdminTestSpec, SettingFieldSchema } from '../../kernel/contracts'
import { cn } from '../../lib/cn'
import { siteTheme } from '../../studio/site'

export const Route = createFileRoute('/admin/settings')({
  validateSearch: (search: Record<string, unknown>): { group?: string } => ({
    group: typeof search.group === 'string' && search.group ? search.group : undefined,
  }),
  component: AdminSettingsPage,
})

const GROUP_ICONS: Readonly<Record<string, ComponentType<{ className?: string }>>> = {
  general: Settings2,
  appearance: Palette,
  analytics: BarChart3,
  auth: KeyRound,
  payments: CreditCard,
  mail: Mail,
  storage_ai: Cpu,
  support_widget: LifeBuoy,
  ops_notify: Bell,
  custom_kv: Sliders,
}

interface OwnerGuideContent {
  readonly titleEn: string
  readonly titleZh: string
  readonly bulletsEn: readonly string[]
  readonly bulletsZh: readonly string[]
  readonly links?: readonly { readonly label: string; readonly href: string }[]
}

const OWNER_ECOSYSTEM_GUIDES: Readonly<Record<string, OwnerGuideContent>> = {
  payments: {
    titleEn: 'Owner Gateway Selection Guide',
    titleZh: '站主支付网关选型建议（仅后台可见）',
    bulletsEn: [
      'Waffo Pancake (Recommended first): AIGC-friendly checkout, open to individual founders without a company entity, and fee-free on your first $1,000.',
      'Dodo Payments: Great partner rate for overseas companies shipping non-AIGC SaaS; applies stricter review to AIGC categories (prefer Waffo for AIGC).',
      'Stripe: Standard global card & subscription processor when your business entity already operates a Stripe account.',
    ],
    bulletsZh: [
      '首选 Waffo Pancake：对 AIGC 产品友好、个人无需海外公司即可申请，且前 $1,000 成交免手续费。',
      '次选 Dodo Payments：适合拥有海外公司主体的非 AIGC 通用 SaaS，合作费率友好；对部分 AIGC 类目审核相对严格（AIGC 产品请优先 Waffo）。',
      '备选 Stripe：已有成熟海外主体与 Stripe 账户时可直接开启，三网关可随时切换并保留老订阅。',
    ],
    links: [
      { label: 'Waffo Pancake ↗', href: 'https://waffo.ai?ref=RAPH01' },
      { label: 'Dodo Payments ↗', href: 'https://app.dodopayments.com/partners/W5PU4ZrGTK/signup' },
    ],
  },
  storage_ai: {
    titleEn: 'Owner AI & Storage Selection Guide',
    titleZh: '站主 AI 与存储选型建议（仅后台可见）',
    bulletsEn: [
      'BF16.ai (Default text) + EvoLink (Default image/video/TTS): Cost-effective default pairing for fast launches and high-throughput media pipelines.',
      'Zero vendor lock-in: Switch freely to OpenRouter or any OpenAI-compatible HTTPS endpoint at any time.',
      'Cloudflare R2 binds natively inside the Worker with zero third-party OAuth broker.',
    ],
    bulletsZh: [
      '默认推荐 BF16.ai（免审查高性价比文本）+ EvoLink（高性价比多模态生图/视频/语音），开箱即用。',
      '完全尊重自选、零锁定：可随时切换至 OpenRouter 或任意自有 HTTPS 兼容端点。',
      'Cloudflare R2 通过 Worker 原生 Binding 直连，无需第三方中转授权。',
    ],
  },
  analytics: {
    titleEn: 'Why A7s.ai First-Party Analytics',
    titleZh: '为什么内置 A7s.ai 行为分析',
    bulletsEn: [
      'Use A7s.ai to analyze real human & AI visitor behavior so you always know exactly what to improve next.',
      'Separates human traffic, AI crawler reads, and AI-referred visitors, and feeds the 5-step Commerce funnel and automated CMO loop.',
    ],
    bulletsZh: [
      '用 A7s.ai 分析用户行为，知道该改什么。',
      '原生分离人类访客、AI 爬虫抓取与 AI 引荐流量，直连 5 步商业转化漏斗与自动 CMO 改版闭环。',
    ],
  },
}

function matchesShowWhen(
  field: SettingFieldSchema,
  allFields: ReadonlyMap<string, SettingFieldSchema>,
  draftValues: Record<string, string | null>,
  persistedValues: SettingsSnapshot['values'],
): boolean {
  const cond = field.showWhen
  if (!cond) return true
  const depField = allFields.get(cond.key)
  const raw =
    draftValues[cond.key] !== undefined
      ? (draftValues[cond.key] ?? '')
      : (persistedValues[cond.key]?.value ??
          (depField?.defaultValue !== undefined ? String(depField.defaultValue) : ''))
  const normalized = String(raw).trim().toLowerCase()
  if (cond.equals !== undefined) {
    return normalized === String(cond.equals).trim().toLowerCase()
  }
  if (cond.in && cond.in.length > 0) {
    return cond.in.some(candidate => normalized === String(candidate).trim().toLowerCase())
  }
  return true
}

function AdminSettingsPage() {
  const queryClient = useQueryClient()
  const { session, refreshSession } = useAdminSession()
  const { locale, t } = useAdminLocale()
  const navigate = useNavigate()
  const zh = locale === 'zh'
  const canWrite = hasAdminCapability(session, 'admin.settings.write')
  const canTest = hasAdminCapability(session, 'admin.settings.test')

  const searchStr = useRouterState({ select: state => state.location.searchStr })
  const urlGroup = new URLSearchParams(searchStr).get('group')?.trim() || ''
  const activeGroup = urlGroup || 'general'

  function selectGroup(groupId: string) {
    void navigate({
      to: '/admin/settings',
      search: prev => ({ ...prev, group: groupId }),
      replace: true,
      resetScroll: false,
    })
  }
  const [draftValues, setDraftValues] = useState<Record<string, string | null>>({})
  const [draftCustomKv, setDraftCustomKv] = useState<Record<string, string | null>>({})
  const [newKvKey, setNewKvKey] = useState('')
  const [newKvVal, setNewKvVal] = useState('')
  const [activeTestSpec, setActiveTestSpec] = useState<AdminTestSpec | null>(null)
  const [themeSaving, setThemeSaving] = useState(false)
  const [collapsedGuides, setCollapsedGuides] = useState<Record<string, boolean>>({})

  // 8-language mail sandbox preview state
  const [mailPreviewKind, setMailPreviewKind] = useState<MailPreviewKind>('login')
  const [mailPreviewLocale, setMailPreviewLocale] = useState<MailPreviewLocale>(locale === 'zh' ? 'zh' : 'en')

  const settingsQuery = useQuery({
    queryKey: ['admin-settings', session.principal.actorId],
    queryFn: () => adminFetch<SettingsSnapshot>('/api/admin/settings'),
  })

  const saveMutation = useMutation({
    mutationFn: (payload: { values?: Record<string, string | null>; customKv?: Record<string, string | null> }) =>
      adminFetch('/api/admin/settings', { method: 'PUT', body: payload }),
    onSuccess: async () => {
      toast.success(locale === 'zh' ? '配置已保存' : 'Settings saved')
      setDraftValues({})
      setDraftCustomKv({})
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-settings'] }),
        refreshSession(),
      ])
    },
    onError: err => toast.error(err.message),
  })

  const data = settingsQuery.data
  const groups = data?.groups ?? []
  const currentGroup = groups.find(g => g.id === activeGroup) ?? groups[0]
  const groupTests = (data?.testSpecs ?? []).filter(tSpec => tSpec.groupId === currentGroup?.id)
  const dirtyCount = Object.keys(draftValues).length + Object.keys(draftCustomKv).length

  const allFieldsMap = useMemo(() => {
    const map = new Map<string, SettingFieldSchema>()
    for (const grp of groups) {
      for (const f of grp.fields) map.set(f.key, f)
    }
    return map
  }, [groups])

  // Compute which secret keys are currently required due to unsaved endpoint URL edits
  const requiredSecretMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const [key] of Object.entries(draftValues)) {
      const field = allFieldsMap.get(key)
      if (!field?.endpointSecretKeys?.length) continue
      for (const secretKey of field.endpointSecretKeys) {
        map.set(secretKey, key)
      }
    }
    return map
  }, [allFieldsMap, draftValues])

  const dirtyCountByGroup = useMemo(() => {
    const counts = new Map<string, number>()
    for (const grp of groups) {
      let c = 0
      for (const f of grp.fields) {
        if (Object.hasOwn(draftValues, f.key)) c += 1
      }
      if (grp.id === 'custom_kv') c += Object.keys(draftCustomKv).length
      if (c > 0) counts.set(grp.id, c)
    }
    return counts
  }, [draftCustomKv, draftValues, groups])

  const effectiveValue = useCallback(
    (key: string): string => {
      if (Object.hasOwn(draftValues, key)) return draftValues[key] ?? ''
      return data?.values[key]?.value ?? ''
    },
    [data, draftValues],
  )

  const testPreviewContext = useMemo(() => {
    if (!activeTestSpec || !data) return []
    const items: Array<{ label: string; value: string }> = []
    if (activeTestSpec.id === 'test.a7s') {
      items.push({ label: zh ? '域名' : 'Domain', value: effectiveValue('A7S_DOMAIN') || (zh ? '未设置' : '(unset)') })
      items.push({ label: zh ? '站点 ID' : 'Site ID', value: effectiveValue('A7S_SITE_ID') || (zh ? '未设置' : '(unset)') })
    } else if (activeTestSpec.id === 'test.mail') {
      items.push({ label: zh ? '发信通道' : 'Provider', value: effectiveValue('COMMERCE_MAIL_PROVIDER') || 'cloudflare' })
      items.push({ label: zh ? '发件人' : 'From', value: effectiveValue('COMMERCE_EMAIL_FROM') || (zh ? '未设置' : '(unset)') })
    } else if (activeTestSpec.id === 'test.storage_ai') {
      items.push({ label: zh ? '文本模型供应商' : 'Text LLM', value: effectiveValue('MEDIA_TEXT_PROVIDER') || 'bf16' })
      items.push({ label: 'R2 Binding', value: data.infraStatus.r2Connected ? (zh ? '已绑定' : 'Connected') : (zh ? '未绑定' : 'Unbound') })
    } else if (activeTestSpec.id === 'test.widget') {
      items.push({ label: zh ? '浮窗供应商' : 'Provider', value: effectiveValue('SUPPORT_CHAT_PROVIDER') || 'none' })
    } else if (activeTestSpec.id === 'test.google_oidc') {
      items.push({ label: 'Client ID', value: effectiveValue('COMMERCE_GOOGLE_ID') || (zh ? '未设置' : '(unset)') })
    }
    return items
  }, [activeTestSpec, data, effectiveValue, zh])

  const brandPreviewKey = `${draftValues.BRAND_NAME ?? ''}|${draftValues.BRAND_LOGO_URL ?? ''}|${draftValues.SUPPORT_EMAIL ?? ''}`
  const serverMailPreviewQuery = useQuery({
    queryKey: ['admin-mail-preview', mailPreviewKind, mailPreviewLocale, brandPreviewKey, effectiveValue('BRAND_NAME'), effectiveValue('BRAND_LOGO_URL'), effectiveValue('SUPPORT_EMAIL')],
    enabled: currentGroup?.id === 'mail' || activeTestSpec?.id === 'test.mail',
    queryFn: () =>
      adminFetch<{ subject: string; html: string; engine: string }>('/api/admin/settings/mail-preview', {
        method: 'POST',
        body: {
          kind: mailPreviewKind,
          language: mailPreviewLocale,
          brandName: effectiveValue('BRAND_NAME') || effectiveValue('SITE_TITLE') || undefined,
          brandLogoUrl: effectiveValue('BRAND_LOGO_URL') || undefined,
          supportEmail: effectiveValue('SUPPORT_EMAIL') || undefined,
        },
      }),
  })

  const localMailPreview = useMemo(() => {
    if (currentGroup?.id !== 'mail' || !data) return null
    return buildMailPreviewHtml({
      kind: mailPreviewKind,
      locale: mailPreviewLocale,
      brandName: effectiveValue('BRAND_NAME') || effectiveValue('SITE_TITLE') || session.site?.brandName,
      brandLogoUrl: effectiveValue('BRAND_LOGO_URL') || session.site?.brandLogoUrl,
      supportEmail: effectiveValue('SUPPORT_EMAIL'),
      origin: typeof window !== 'undefined' ? window.location.origin : 'https://app.example.com',
    })
  }, [
    currentGroup?.id,
    data,
    effectiveValue,
    mailPreviewKind,
    mailPreviewLocale,
    session.site?.brandLogoUrl,
    session.site?.brandName,
  ])

  const mailPreview = serverMailPreviewQuery.data ?? localMailPreview

  function updateDraft(key: string, value: string | null) {
    setDraftValues(prev => ({ ...prev, [key]: value }))
  }

  async function handleThemePresetChange(next: { preset: string; mode: string }) {
    if (!canWrite || !data?.canPersist) return
    setThemeSaving(true)
    try {
      await adminFetch('/api/admin/settings', {
        method: 'PUT',
        body: { values: { THEME_PRESET: next.preset, THEME_MODE: next.mode } },
      })
      setDraftValues(prev => {
        if (!Object.hasOwn(prev, 'THEME_PRESET') && !Object.hasOwn(prev, 'THEME_MODE')) return prev
        const { THEME_PRESET: _p, THEME_MODE: _m, ...rest } = prev
        return rest
      })
      toast.success(
        locale === 'zh'
          ? `主题已切换为 ${next.preset}（${next.mode}）`
          : `Theme updated to ${next.preset} (${next.mode})`,
      )
      await queryClient.invalidateQueries({ queryKey: ['admin-settings'] })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : (zh ? '主题保存失败，已恢复原主题' : 'Failed to save theme'))
      throw error
    } finally {
      setThemeSaving(false)
    }
  }

  function addCustomKvEntry() {
    const cleanKey = newKvKey.trim().startsWith('custom.') ? newKvKey.trim() : `custom.${newKvKey.trim()}`
    if (!CUSTOM_KV_KEY_RE.test(cleanKey)) {
      toast.error(zh ? '键名必须匹配 custom.<小写键名>（前缀后 2–63 位小写字母、数字或下划线）' : 'Key must match custom.<lowercase_key> (2–63 chars after prefix)')
      return
    }
    setDraftCustomKv(prev => ({ ...prev, [cleanKey]: newKvVal }))
    setNewKvKey('')
    setNewKvVal('')
  }

  if (settingsQuery.isLoading || !data) {
    return <Skeleton className="h-96 rounded-[var(--radius-card)]" />
  }

  const mergedCustomKv: Record<string, string> = { ...data.customKv }
  for (const [k, v] of Object.entries(draftCustomKv)) {
    if (v === null) delete mergedCustomKv[k]
    else mergedCustomKv[k] = v
  }

  const activeGuide = currentGroup ? OWNER_ECOSYSTEM_GUIDES[currentGroup.id] : undefined
  const settingValue = (key: string) =>
    draftValues[key] !== undefined ? String(draftValues[key] ?? '') : (data.values[key]?.value ?? '')
  const defaultGuideCollapsed =
    currentGroup?.id === 'storage_ai'
      ? (settingValue('MEDIA_TEXT_PROVIDER') || 'bf16') !== 'bf16'
      : currentGroup?.id === 'payments'
        ? settingValue('WAFFO_ENABLED') !== 'true' &&
          (settingValue('DODO_ENABLED') === 'true' || settingValue('STRIPE_ENABLED') === 'true')
        : false
  const envSourcedCount = Object.values(data.values).filter(e => e.source === 'env').length

  const isGuideCollapsed = currentGroup
    ? (collapsedGuides[currentGroup.id] ?? defaultGuideCollapsed)
    : false

  return (
    <div className="space-y-6 pb-20">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">{t('settings.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('settings.subtitle')}</p>
      </div>

      {!data.canPersist ? (
        <div className="rounded-[var(--radius-card)] bg-muted/60 px-4 py-3 text-xs text-muted-foreground ring-1 ring-foreground/8">
          {t('settings.readOnlyBanner')}
        </div>
      ) : null}

      {data.corruptedKeys.length > 0 ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-[var(--radius-card)] bg-destructive/10 px-4 py-3 text-xs text-foreground ring-1 ring-destructive/30 sm:flex-row sm:items-start sm:justify-between"
        >
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-destructive-ink">
              <AlertTriangle className="size-4" aria-hidden="true" />
              {zh ? '检测到密文无法解密的密钥项' : 'Encrypted settings that cannot be decrypted'}
            </div>
            <p className="text-muted-foreground">
              {zh
                ? '这些密钥无法使用当前 RUNTIME_CONFIG_MASTER_KEY 解密（主密钥可能已轮换）。请重新输入明文并保存以恢复。'
                : 'These entries cannot be decrypted with the current RUNTIME_CONFIG_MASTER_KEY. Re-enter and save their values to recover.'}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {data.corruptedKeys.map(k => (
                <Badge key={k} variant="destructive" className="font-mono text-[10px]">
                  {k}
                </Badge>
              ))}
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0 self-start"
            onClick={() => {
              const targetKey = data.corruptedKeys[0]
              if (!targetKey) return
              const targetGroup = groups.find(g => g.fields.some(f => f.key === targetKey))
              if (targetGroup) selectGroup(targetGroup.id)
              window.setTimeout(() => {
                document.getElementById(`setting-field-${targetKey}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                document.getElementById(`setting-field-${targetKey}`)?.focus()
              }, 80)
            }}
          >
            {zh ? '前往修复' : 'Fix now'}
          </Button>
        </div>
      ) : null}

      {envSourcedCount > 0 ? (
        <div className="rounded-[var(--radius-card)] bg-info/10 px-4 py-2.5 text-xs text-muted-foreground ring-1 ring-info/25">
          {zh
            ? `提示：当前有 ${envSourcedCount} 项配置来自 平台环境变量或 Secret 绑定（标记为「环境变量」）。非保护型配置在后台保存到 D1 后将优先生效；受保护密钥与运行时基础设施绑定仅能通过环境变量调整。`
            : `Notice: ${envSourcedCount} setting(s) currently come from platform env/secrets. Non-protected settings saved here to D1 take precedence; protected secrets and runtime bindings stay env-managed.`}
        </div>
      ) : null}

      {/* macOS System Settings style 2-column layout (mobile horizontal strip + desktop sticky left rail) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[220px_minmax(0,1fr)] lg:items-start">
        <nav
          aria-label={zh ? '配置分组' : 'Settings groups'}
          className="flex gap-1.5 overflow-x-auto pb-1 lg:sticky lg:top-20 lg:flex-col lg:overflow-visible lg:pb-0"
        >
          {groups.map(group => {
            const active = currentGroup?.id === group.id
            const Icon = GROUP_ICONS[group.id] ?? Settings2
            const groupDirty = dirtyCountByGroup.get(group.id) ?? 0
            const label = localizeSettingGroupLabel(group.id, group.label, locale)
            return (
              <button
                key={group.id}
                type="button"
                onClick={() => selectGroup(group.id)}
                className={cn(
                  'flex shrink-0 items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors lg:w-full',
                  active
                    ? 'bg-sidebar-accent text-sidebar-accent-foreground shadow-2xs ring-1 ring-inset ring-foreground/10'
                    : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{label}</span>
                </span>
                {groupDirty > 0 ? (
                  <Badge variant="warning" className="h-4 min-w-4 justify-center px-1 text-[10px]">
                    {groupDirty}
                  </Badge>
                ) : null}
              </button>
            )
          })}
        </nav>

        {currentGroup ? (
          <div className="min-w-0 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-foreground">
                  {localizeSettingGroupLabel(currentGroup.id, currentGroup.label, locale)}
                </h2>
                {localizeSettingGroupDesc(currentGroup.id, currentGroup.description, locale) ? (
                  <p className="text-xs text-muted-foreground">{localizeSettingGroupDesc(currentGroup.id, currentGroup.description, locale)}</p>
                ) : null}
              </div>
              {canTest && groupTests.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {groupTests.map(spec => (
                    <Button
                      key={spec.id}
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-1.5 text-xs"
                      onClick={() => setActiveTestSpec(spec)}
                    >
                      <FlaskConical className="size-3.5" aria-hidden="true" />
                      {localizeTestSpec(spec, locale).title}
                    </Button>
                  ))}
                </div>
              ) : null}
            </div>

            {/* Restrained Owner-Only Ecosystem Guide Card (Payments / Storage & AI / Analytics) */}
            {activeGuide ? (
              <div className="rounded-[var(--radius-card)] bg-muted/35 px-4 py-3 ring-1 ring-foreground/8">
                <button
                  type="button"
                  onClick={() =>
                    setCollapsedGuides(prev => ({ ...prev, [currentGroup.id]: !isGuideCollapsed }))
                  }
                  className="flex w-full items-center justify-between gap-2 text-left"
                >
                  <span className="flex items-center gap-2 text-xs font-semibold text-foreground">
                    <Sparkles className="size-3.5 text-info-ink" aria-hidden="true" />
                    {locale === 'zh' ? activeGuide.titleZh : activeGuide.titleEn}
                  </span>
                  {isGuideCollapsed ? (
                    <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  ) : (
                    <ChevronUp className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  )}
                </button>
                {!isGuideCollapsed ? (
                  <div className="mt-2 space-y-2">
                    <ul className="space-y-1 pl-5 text-xs leading-relaxed text-muted-foreground list-disc">
                      {(locale === 'zh' ? activeGuide.bulletsZh : activeGuide.bulletsEn).map(line => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                    {activeGuide.links && activeGuide.links.length > 0 && (
                      <div className="flex flex-wrap items-center gap-3 pl-5 pt-1 text-xs font-medium">
                        {activeGuide.links.map(item => (
                          <a
                            key={item.href}
                            href={item.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary-ink underline-offset-4 hover:underline"
                          >
                            {item.label}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Dedicated Instant-Preview 0-Purple DESIGN.md Gallery in Appearance Group */}
            {currentGroup.id === 'appearance' ? (
              <DesignPresetGallery
                value={draftValues.THEME_PRESET ?? data.values.THEME_PRESET?.value ?? undefined}
                mode={draftValues.THEME_MODE ?? data.values.THEME_MODE?.value ?? undefined}
                compiledDesignSlug={siteTheme.designSlug}
                canPersist={data.canPersist && canWrite}
                saving={themeSaving}
                locale={locale}
                onChange={handleThemePresetChange}
              />
            ) : null}

            <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
              {currentGroup.fields
                .filter(field => {
                  if (currentGroup.id === 'appearance' && (field.key === 'THEME_PRESET' || field.key === 'THEME_MODE')) {
                    return false
                  }
                  return matchesShowWhen(field, allFieldsMap, draftValues, data.values)
                })
                .map(field => (
                  <SettingField
                    key={field.key}
                    field={field}
                    entry={data.values[field.key]}
                    draftValue={draftValues[field.key]}
                    canPersist={data.canPersist && canWrite}
                    hasMasterSecret={data.hasMasterSecret}
                    requiredByEndpointKey={requiredSecretMap.get(field.key) ?? null}
                    locale={locale}
                    onChange={updateDraft}
                  />
                ))}
            </div>

            {/* Live 8-Language Transactional Mail HTML Sandbox Preview under Mail Group */}
            {currentGroup.id === 'mail' && mailPreview ? (
              <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-sm">
                      <Eye className="size-4 text-info-ink" aria-hidden="true" />
                      {t('settings.mailPreviewTitle')}
                    </CardTitle>
                    <CardDescription className="text-xs">{t('settings.mailPreviewDesc')}</CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <NativeSelect
                      size="sm"
                      aria-label={zh ? '预览模板类型' : 'Preview template'}
                      wrapperClassName="w-36"
                      value={mailPreviewKind}
                      onChange={e => setMailPreviewKind(e.target.value as MailPreviewKind)}
                    >
                      {MAIL_PREVIEW_KINDS.map(k => (
                        <option key={k.id} value={k.id}>
                          {locale === 'zh' ? k.zh : k.en}
                        </option>
                      ))}
                    </NativeSelect>
                    <NativeSelect
                      size="sm"
                      aria-label={zh ? '预览语言' : 'Preview language'}
                      wrapperClassName="w-40"
                      value={mailPreviewLocale}
                      onChange={e => setMailPreviewLocale(e.target.value as MailPreviewLocale)}
                    >
                      {MAIL_PREVIEW_LOCALES.map(l => (
                        <option key={l.code} value={l.code}>
                          {l.label}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  <div className="rounded-lg bg-muted/45 px-3 py-1.5 text-xs text-muted-foreground">
                    <strong className="text-foreground">{zh ? '邮件主题' : 'Subject'}:</strong> {mailPreview.subject}
                  </div>
                  <iframe
                    title={zh ? '事务邮件 HTML 沙箱预览' : 'Transactional email HTML preview'}
                    sandbox=""
                    srcDoc={mailPreview.html}
                    className="h-[360px] w-full rounded-[var(--radius-card)] border border-border bg-white"
                  />
                </CardContent>
              </Card>
            ) : null}

            {/* Infrastructure Binding Status & Custom KV under Custom Runtime KV group */}
            {currentGroup.customRenderer === 'custom-kv' || currentGroup.id === 'custom_kv' ? (
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">{zh ? 'Cloudflare 运行时绑定（只读）' : 'Cloudflare Bindings (Read-Only)'}</CardTitle>
                    <CardDescription>{zh ? '直接从运行时环境变量探测，无法通过表单修改。' : 'Detected directly from runtime env.'}</CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-wrap gap-2">
                    <Badge variant={data.infraStatus.d1Connected ? 'success' : 'secondary'}>
                      D1: {data.infraStatus.d1Connected ? (zh ? '已连接' : 'Connected') : (zh ? '未绑定' : 'Unbound')}
                    </Badge>
                    <Badge variant={data.infraStatus.r2Connected ? 'success' : 'secondary'}>
                      R2 Media: {data.infraStatus.r2Connected ? (zh ? '已绑定' : 'Connected') : (zh ? '未绑定' : 'Unbound')}
                    </Badge>
                    <Badge variant={data.infraStatus.cloudflareMailBinding ? 'success' : 'secondary'}>
                      Email Routing: {data.infraStatus.cloudflareMailBinding ? (zh ? '已绑定' : 'Bound') : (zh ? '未绑定' : 'Unbound')}
                    </Badge>
                    <Badge variant={data.infraStatus.turnstileSecretConfigured ? 'success' : 'secondary'}>
                      Turnstile: {data.infraStatus.turnstileSecretConfigured ? (zh ? '已配置' : 'Configured') : (zh ? '未设置' : 'Unset')}
                    </Badge>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">{zh ? '自定义特性开关 (custom.*)' : 'Custom Feature Flags (custom.*)'}</CardTitle>
                    <CardDescription>{zh ? '可通过运行时配置读取的非加密字符串键值。' : 'Non-secret string values accessible via runtime config.'}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {Object.entries(mergedCustomKv).map(([k, v]) => (
                      <div key={k} className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-1.5 text-xs">
                        <span className="truncate font-mono">{k} = {v}</span>
                        {canWrite && data.canPersist ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`${zh ? '删除' : 'Remove'} ${k}`}
                            onClick={() => setDraftCustomKv(prev => ({ ...prev, [k]: null }))}
                          >
                            <Trash2 className="size-3.5 text-destructive-ink" aria-hidden="true" />
                          </Button>
                        ) : null}
                      </div>
                    ))}
                    {canWrite && data.canPersist ? (
                      <div className="flex gap-2">
                        <Input
                          value={newKvKey}
                          onChange={e => setNewKvKey(e.target.value)}
                          placeholder="custom.banner_text"
                          className="h-8 font-mono text-xs"
                        />
                        <Input
                          value={newKvVal}
                          onChange={e => setNewKvVal(e.target.value)}
                          placeholder={zh ? '键值' : 'Value'}
                          className="h-8 text-xs"
                        />
                        <Button type="button" size="sm" className="h-8" onClick={addCustomKvEntry}>
                          <Plus className="size-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              </div>
            ) : null}

            {/* Runtime infrastructure binding read-only snapshot for groups that depend on runtime bindings */}
            {['auth', 'payments', 'mail', 'storage_ai', 'support_widget', 'ops_notify'].includes(currentGroup.id) ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-card)] bg-muted/30 px-3.5 py-2.5 text-xs ring-1 ring-foreground/8">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-muted-foreground">
                    {zh ? '运行时绑定状态（只读）：' : 'Runtime bindings (read-only):'}
                  </span>
                  <Badge variant={data.infraStatus.d1Connected ? 'success' : 'secondary'}>
                    D1 {data.infraStatus.d1Connected ? (zh ? '已连接' : 'Connected') : (zh ? '未绑定' : 'Unbound')}
                  </Badge>
                  <Badge variant={data.infraStatus.r2Connected ? 'success' : 'secondary'}>
                    R2 {data.infraStatus.r2Connected ? (zh ? '已绑定' : 'Connected') : (zh ? '未绑定' : 'Unbound')}
                  </Badge>
                  <Badge variant={data.infraStatus.cloudflareMailBinding ? 'success' : 'secondary'}>
                    Email Routing {data.infraStatus.cloudflareMailBinding ? (zh ? '已绑定' : 'Bound') : (zh ? '未绑定' : 'Unbound')}
                  </Badge>
                  <Badge variant={data.infraStatus.turnstileSecretConfigured ? 'success' : 'secondary'}>
                    Turnstile {data.infraStatus.turnstileSecretConfigured ? (zh ? '已配置' : 'Configured') : (zh ? '未设置' : 'Unset')}
                  </Badge>
                </div>
                <span className="text-[11px] text-muted-foreground">
                  {zh ? '平台环境实时探测，不由表单修改' : 'Live runtime env probe — not changed by form'}
                </span>
              </div>
            ) : null}

            {/* Upstream Webhook & key checklist after payment saves */}
            {currentGroup.id === 'payments' ? (
              <Card>
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="text-sm">
                      {zh ? '上游 Webhook 与密钥核对清单' : 'Upstream Webhook & Key Verification Checklist'}
                    </CardTitle>
                    <div className="flex items-center gap-2">
                      <Badge variant={settingValue('COMMERCE_MODE') === 'live' ? 'success' : 'warning'}>
                        {zh ? '环境' : 'Env'}: {settingValue('COMMERCE_MODE') || 'test'}
                      </Badge>
                      {canTest && data.testSpecs.some(spec => spec.id === 'test.payments') ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 gap-1 text-xs"
                          onClick={() => {
                            const spec = data.testSpecs.find(item => item.id === 'test.payments')
                            if (spec) setActiveTestSpec(spec)
                          }}
                        >
                          <FlaskConical className="size-3" aria-hidden="true" />
                          {zh ? '测试支付密钥' : 'Test Payment Keys'}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  <CardDescription className="text-xs leading-relaxed">
                    {zh
                      ? '保存支付密钥后，请在对应支付商后台把 Webhook 地址配置为下列当前站点地址，并逐项核对密钥已就绪（环境需与 COMMERCE_MODE 一致）。'
                      : 'After saving payment keys, register these exact webhook URLs in each provider dashboard and verify key readiness below (matching COMMERCE_MODE).'}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    {(
                      [
                        { provider: 'Waffo Pancake', path: '/api/commerce/webhooks/waffo', enabled: settingValue('WAFFO_ENABLED') === 'true', keys: ['WAFFO_MERCHANT_ID', 'WAFFO_STORE_ID', 'WAFFO_PRIVATE_KEY', 'WAFFO_WEBHOOK_PUBLIC_KEY'] },
                        { provider: 'Dodo Payments', path: '/api/commerce/webhooks/dodo', enabled: settingValue('DODO_ENABLED') === 'true', keys: ['DODO_API_KEY', 'DODO_WEBHOOK_SECRET', 'DODO_BUSINESS_ID'] },
                        { provider: 'Stripe', path: '/api/commerce/webhooks/stripe', enabled: settingValue('STRIPE_ENABLED') === 'true', keys: ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'] },
                      ] as const
                    ).map(item => {
                      const origin = typeof window !== 'undefined' ? window.location.origin : ''
                      const fullUrl = `${origin}${item.path}`
                      return (
                        <div
                          key={item.provider}
                          className={cn(
                            'space-y-2 rounded-[var(--radius-card)] p-3 ring-1',
                            item.enabled ? 'bg-primary/6 ring-primary-ink/25' : 'bg-muted/25 ring-foreground/8',
                          )}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                              <span>{item.provider}</span>
                              <Badge variant={item.enabled ? 'success' : 'secondary'} className="text-[10px]">
                                {item.enabled ? (zh ? '已启用' : 'Enabled') : (zh ? '未启用' : 'Disabled')}
                              </Badge>
                            </div>
                            <span className="text-[11px] text-muted-foreground">
                              {zh ? `密钥 ${item.keys.filter(k => Boolean(settingValue(k).trim())).length}/${item.keys.length} 已就绪` : `${item.keys.filter(k => Boolean(settingValue(k).trim())).length}/${item.keys.length} keys configured`}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 rounded-md bg-background px-2.5 py-1.5 ring-1 ring-foreground/8">
                            <code className="min-w-0 flex-1 break-all font-mono text-[11px] text-foreground">{fullUrl}</code>
                            <CopyButton value={fullUrl} />
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {item.keys.map(k => {
                              const ready = Boolean(settingValue(k).trim())
                              const source = data.values[k]?.source
                              return (
                                <Badge key={k} variant={ready ? 'outline' : 'warning'} className="font-mono text-[10px]">
                                  {k}: {ready ? (source === 'env' ? (zh ? '环境变量' : 'env') : (zh ? '已配置' : 'set')) : (zh ? '缺失' : 'missing')}
                                </Badge>
                              )
                            })}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    {zh
                      ? '提示：Waffo 自定义 Webhook 公钥模式需同时开启 STARTER_WAFFO_CUSTOM_WEBHOOK_KEY=true；Stripe 需固定 API 版本与签名密钥一致。所有密钥输入框在保存前均可先点击右上角「测试支付密钥」在线验证。'
                      : 'Tip: Waffo custom webhook key mode also needs STARTER_WAFFO_CUSTOM_WEBHOOK_KEY=true. Always run the key test with your unsaved edits before saving live credentials.'}
                  </p>
                </CardContent>
              </Card>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Floating Frosted Sticky Save Bar */}
      {dirtyCount > 0 && canWrite && data.canPersist ? (
        <div className="fixed inset-x-0 bottom-4 z-40 mx-auto flex w-[min(36rem,calc(100%-2rem))] items-center justify-between gap-3 rounded-2xl bg-popover/92 px-4 py-2.5 shadow-xl ring-1 ring-foreground/12 backdrop-blur-xl">
          <div className="flex items-center gap-2 text-xs font-medium text-foreground">
            <Badge variant="warning" className="text-[10px]">
              {dirtyCount}
            </Badge>
            <span>{t('common.unsavedChanges')}</span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() => {
                setDraftValues({})
                setDraftCustomKv({})
              }}
            >
              {t('common.discard')}
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              disabled={saveMutation.isPending}
              onClick={() => saveMutation.mutate({ values: draftValues, customKv: draftCustomKv })}
            >
              <Save className="size-3.5" aria-hidden="true" />
              {t('common.save')}
            </Button>
          </div>
        </div>
      ) : null}

      <DirtyRouteGuard dirty={dirtyCount > 0} locale={locale} />

      <SettingsTestDialog
        open={Boolean(activeTestSpec)}
        onOpenChange={open => { if (!open) setActiveTestSpec(null) }}
        spec={activeTestSpec}
        unsavedOverrides={draftValues}
        previewContext={testPreviewContext}
        locale={locale}
        renderMailPreview={async ({ kind, language }) => {
          return adminFetch<{ subject: string; html: string; engine: string }>('/api/admin/settings/mail-preview', {
            method: 'POST',
            body: {
              kind,
              language,
              brandName: effectiveValue('BRAND_NAME') || effectiveValue('SITE_TITLE') || undefined,
              brandLogoUrl: effectiveValue('BRAND_LOGO_URL') || undefined,
              supportEmail: effectiveValue('SUPPORT_EMAIL') || undefined,
            },
          })
        }}
        onRunTest={payload =>
          adminFetch<SettingTestResult>('/api/admin/settings/test', {
            method: 'POST',
            body: payload,
          })
        }
      />
    </div>
  )
}
