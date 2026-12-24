import { createFileRoute } from '@tanstack/react-router'
import { AlertCircle, CheckCircle2, Loader2, Lock, Trash2, Upload } from 'lucide-react'
import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react'
import { useAccountWorkspace } from '../commerce/account-context.tsx'
import { accountCustomization } from '../commerce/account-custom.tsx'
import { viewKey } from '../commerce/account-events.ts'
import { resolveAccountChromePolicy } from '../commerce/account-surface-policy.ts'
import { getAuthCopy } from '../commerce/auth/auth-copy.ts'
import { resolveAuthErrorMessage } from '../commerce/auth/auth-errors.ts'
import { resolveCreditUnitCopy } from '../commerce/billing/credit-unit.ts'
import { resolveAccountBillingSurface } from '../commerce/billing/surface-mode.ts'
import { messages } from '../commerce/messages.ts'
import type { Preferences } from '../commerce/settings.ts'
import { settingsCopy } from '../commerce/settings-copy.ts'
import { getSupportCopy } from '../commerce/support-copy.ts'
import { Button } from '../components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card'
import { Input } from '../components/ui/input'
import { avatarInitials, avatarToneClass } from '../lib/avatar'
import { cn } from '../lib/cn'
import { privateRouteHead } from '../page-titles'
import { productConfig } from '../product-config'
import { createdAtLeastV180, siteCreditUnit } from '../studio/site'

export const Route = createFileRoute('/account/profile')({ head: ({ match }) => privateRouteHead('account.profile', match), component: AccountProfilePage })

const MAX_AVATAR_BYTES = 2 * 1024 * 1024

function AccountProfilePage() {
  const { dashboard: { space }, readOnlyViewAs } = useAccountWorkspace()
  return <ProfileEditor key={`${viewKey(space)}:${readOnlyViewAs}:${Boolean(space.settings)}`} />
}

function ProfileEditor() {
  const workspace = useAccountWorkspace()
  const { language, dashboard, scope, readOnlyViewAs, request, refresh, updateSettingsLocal } = workspace
  const copy = messages[language]
  const words = settingsCopy[language]
  const ui = getAuthCopy(language)
  const { space } = dashboard
  const settings = space.settings

  const profile = settings?.profile
  const [nameEdit, setNameEdit] = useState<{ original: string; value: string }>()
  const [balanceEdit, setBalanceEdit] = useState<boolean>()
  const [savedRevision, setSavedRevision] = useState<number>()
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const pendingSave = useRef<AbortController | null>(null)

  const [avatarBusy, setAvatarBusy] = useState(false)
  const [avatarMsg, setAvatarMsg] = useState('')
  const [avatarError, setAvatarError] = useState('')
  const [dragActive, setDragActive] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  // Refreshes replace the layout's read signal. Only leaving this editor
  // (including a change of session or workspace) invalidates its pending write.
  useEffect(() => () => pendingSave.current?.abort(), [])

  // Store only edits. A matching server value settles an edit, so a later
  // change can flow through again. A boolean cannot have a third, conflicting value.
  const saved = savedRevision !== undefined && savedRevision === profile?.revision
  if (nameEdit && (saved || nameEdit.value === profile?.name)) setNameEdit(undefined)
  if (balanceEdit !== undefined && (saved || balanceEdit === profile?.lowBalance)) setBalanceEdit(undefined)
  const unchanged = !nameEdit && balanceEdit === undefined
  const conflict = nameEdit && nameEdit.original !== profile?.name

  function clearFeedback() {
    setSavedRevision(undefined)
    setErrorMsg('')
  }

  function cancelEdits() {
    clearFeedback()
    setNameEdit(undefined)
    setBalanceEdit(undefined)
  }

  const canAvatar = Boolean(space.canAvatar)
  const avatarUrl = settings?.avatarUrl
  const displayName = profile?.name?.trim() || copy[space.kind]
  const initial = avatarInitials(displayName, space.accountId)
  const avatarTone = avatarToneClass(space.accountId)

  async function uploadAvatarFile(file: File) {
    setAvatarError('')
    setAvatarMsg('')
    if (file.size <= 0 || file.size > MAX_AVATAR_BYTES) {
      setAvatarError(resolveAuthErrorMessage(language, 'avatar_too_large'))
      return
    }
    const allowedMime = ['image/png', 'image/jpeg', 'image/webp'].includes(file.type)
    const allowedExtFallback = !file.type && /\.(?:png|jpe?g|webp)$/i.test(file.name)
    if (!allowedMime && !allowedExtFallback) {
      setAvatarError(resolveAuthErrorMessage(language, 'invalid_avatar_format'))
      return
    }
    setAvatarBusy(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      const response = await fetch('/api/commerce/profile/avatar', {
        method: 'POST',
        headers: {
          'X-Account-Scope': scope,
          ...(space.session ? { 'X-Account-Session': space.session } : {}),
        },
        body: formData,
        credentials: 'same-origin',
        cache: 'no-store',
      })
      const payload = (await response.json().catch(() => ({}))) as { avatarUrl?: string; error?: string }
      if (!response.ok) {
        const code = payload.error ?? 'commerce_error'
        if (code === 'scope_changed' || code === 'sign_in_required') {
          await refresh(copy.changed)
          return
        }
        setAvatarError(resolveAuthErrorMessage(language, code))
        return
      }
      if (payload.avatarUrl) {
        updateSettingsLocal(prev => ({ ...prev, avatarUrl: payload.avatarUrl }))
      }
      setAvatarMsg(ui.avatarUpdated)
    } catch (err) {
      setAvatarError(resolveAuthErrorMessage(language, err))
    } finally {
      setAvatarBusy(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  async function handleRemoveAvatar() {
    if (avatarBusy) return
    setAvatarBusy(true)
    setAvatarError('')
    setAvatarMsg('')
    try {
      await request('profile/avatar', { method: 'DELETE' })
      updateSettingsLocal(prev => {
        const next = { ...prev }
        delete next.avatarUrl
        return next
      })
      setAvatarMsg(ui.avatarRemoved)
    } catch (err) {
      setAvatarError(resolveAuthErrorMessage(language, err))
    } finally {
      setAvatarBusy(false)
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragActive(false)
    if (!canAvatar || avatarBusy) return
    const file = event.dataTransfer.files?.[0]
    if (file) void uploadAvatarFile(file)
  }

  async function handleProfileSave(event: FormEvent) {
    event.preventDefault()
    if (!profile || unchanged || conflict || readOnlyViewAs || pendingSave.current) return
    const controller = new AbortController()
    pendingSave.current = controller
    setSaving(true)
    clearFeedback()
    try {
      const updated = await request<Preferences>('profile', {
        signal: controller.signal,
        form: {
          name: nameEdit?.value ?? profile.name,
          lowBalance: balanceEdit ?? profile.lowBalance,
          revision: profile.revision,
        },
      })
      if (controller.signal.aborted) return
      updateSettingsLocal(prev => prev.profile.revision > updated.revision ? prev : { ...prev, profile: updated })
      setSavedRevision(updated.revision)
    } catch (err) {
      if (controller.signal.aborted) return
      const code = err instanceof Error ? err.message : ''
      if (code === 'scope_changed') {
        // A revision mismatch and a changed workspace both return 409.
        setErrorMsg(words.reviewProfile)
        await refresh()
      } else if (['sign_in_required', 'account_suspended', 'forbidden', 'view_as_read_only', 'view_as_expired'].includes(code)) {
        cancelEdits()
        await refresh(copy.changed)
      } else {
        setErrorMsg(resolveAuthErrorMessage(language, err))
      }
    } finally {
      pendingSave.current = null
      setSaving(false)
    }
  }

  const creditCopy = resolveCreditUnitCopy(language, productConfig.creditUnit ?? siteCreditUnit, { copy, words, ui })
  const billingSurface = resolveAccountBillingSurface({
    products: dashboard.billing.products,
    orders: dashboard.billing.orders,
    units: dashboard.access.units,
    subscriptions: dashboard.access.subscriptions,
    frozenDisputeCredits: dashboard.access.frozenDisputeCredits,
    hasCreditHistory: dashboard.access.hasCreditHistory,
  })
  const chromePolicy = resolveAccountChromePolicy({
    teamsEnabled: Boolean(space.teams),
    accountKind: space.kind,
    accountCount: space.accounts.length,
    canAvatar: Boolean(canAvatar),
    hasAvatarUrl: Boolean(avatarUrl),
    hasPlansOrCredits: billingSurface.showCredits || billingSurface.showSubscriptions,
    showCredits: billingSurface.showCredits,
    hasRedeem: Boolean(space.canRedeem),
    supportOpenCount: 0,
    hasSupportTickets: false,
    hasOpenDispute: false,
    isV180Plus: createdAtLeastV180,
  })

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-[var(--heading-weight)] tracking-[var(--heading-tracking)] text-foreground">
          {words.profile}
        </h1>
        <p className="text-sm text-muted-foreground">
          {chromePolicy.showAvatarUploadCard ? ui.avatarSubtitle : words.notifications}
        </p>
      </div>

      {/* Avatar Card */}
      {chromePolicy.showAvatarUploadCard && (
        <Card>
          <CardHeader>
            <CardTitle>{ui.avatarTitle}</CardTitle>
            <CardDescription>{canAvatar ? ui.avatarSubtitle : ui.avatarUnavailable}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <section
              aria-label={ui.avatarTitle}
              onDragOver={event => {
                if (!canAvatar) return
                event.preventDefault()
                setDragActive(true)
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={onDrop}
              className={`flex flex-wrap items-center gap-5 rounded-[var(--radius-card)] border border-dashed p-5 transition-colors ${
                dragActive ? 'border-primary bg-primary/5' : 'border-border bg-muted/20'
              }`}
            >
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={displayName}
                  className="size-16 shrink-0 rounded-full object-cover ring-2 ring-border"
                />
              ) : (
                <span
                  aria-hidden="true"
                  className={cn(
                    'flex size-16 shrink-0 items-center justify-center rounded-full text-xl font-semibold ring-1 ring-inset',
                    avatarTone,
                  )}
                >
                  {initial}
                </span>
              )}

              <div className="min-w-0 flex-1 space-y-2">
                <div className="text-sm font-medium text-foreground [overflow-wrap:anywhere]">{displayName}</div>
                {canAvatar ? (
                  <>
                    <p className="text-xs text-muted-foreground">{ui.avatarHint}</p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="sr-only"
                        onChange={event => {
                          const file = event.target.files?.[0]
                          if (file) void uploadAvatarFile(file)
                        }}
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={avatarBusy || readOnlyViewAs}
                        title={readOnlyViewAs ? words.viewAsReadOnlyTooltip : undefined}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        {avatarBusy ? (
                          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                        ) : readOnlyViewAs ? (
                          <Lock className="size-3.5 shrink-0 opacity-75" aria-hidden="true" />
                        ) : (
                          <Upload className="size-3.5" aria-hidden="true" />
                        )}
                        <span>{avatarUrl ? ui.avatarReplace : ui.avatarUpload}</span>
                      </Button>
                      {avatarUrl && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={avatarBusy || readOnlyViewAs}
                          title={readOnlyViewAs ? words.viewAsReadOnlyTooltip : undefined}
                          onClick={() => void handleRemoveAvatar()}
                          className="text-destructive-ink hover:text-destructive-ink"
                        >
                          {readOnlyViewAs ? (
                            <Lock className="size-3.5 shrink-0 opacity-75" aria-hidden="true" />
                          ) : (
                            <Trash2 className="size-3.5" aria-hidden="true" />
                          )}
                          <span>{ui.avatarRemove}</span>
                        </Button>
                      )}
                    </div>
                  </>
                ) : createdAtLeastV180 ? null : (
                  <p className="text-xs text-muted-foreground">{ui.avatarUnavailable}</p>
                )}
              </div>
            </section>

            {avatarMsg && (
              <div role="status" className="flex items-center gap-2 text-xs text-success-ink">
                <CheckCircle2 className="size-4" aria-hidden="true" />
                <span>{avatarMsg}</span>
              </div>
            )}
            {avatarError && (
              <div role="alert" className="flex items-center gap-2 text-xs text-destructive-ink">
                <AlertCircle className="size-4" aria-hidden="true" />
                <span>{avatarError}</span>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Preferences Card */}
      {profile && (
        <Card>
          <CardHeader>
            {chromePolicy.showAvatarUploadCard ? (
              <>
                <CardTitle>{words.profile}</CardTitle>
                <CardDescription>{words.notifications}</CardDescription>
              </>
            ) : (
              <div className="flex min-w-0 items-center gap-3.5">
                <span
                  aria-hidden="true"
                  className={cn(
                    'flex size-12 shrink-0 items-center justify-center rounded-full text-base font-semibold ring-1 ring-inset',
                    avatarTone,
                  )}
                >
                  {initial}
                </span>
                <div className="min-w-0 space-y-0.5">
                  <CardTitle className="truncate">{displayName}</CardTitle>
                  <CardDescription>{words.notifications}</CardDescription>
                </div>
              </div>
            )}
          </CardHeader>
          <CardContent>
            <form onSubmit={event => void handleProfileSave(event)} className="space-y-5">
              {conflict && (
                <div role="alert" className="space-y-2 rounded-[var(--radius-sm)] border border-warning/40 bg-warning/10 p-3 text-sm">
                  <p>{words.nameConflict} <bdi className="break-all font-medium">“{profile.name}”</bdi></p>
                  <Button type="button" size="sm" variant="outline" disabled={saving}
                    onClick={() => {
                      clearFeedback()
                      setNameEdit({ ...nameEdit, original: profile.name })
                    }}
                  >
                    {words.keepName}
                  </Button>
                </div>
              )}
              {errorMsg && !conflict && (
                <div role="alert" className="flex items-center gap-2 rounded-[var(--radius-sm)] border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive-ink">
                  <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="max-w-md space-y-1.5">
                <label htmlFor="profile-name" className="block text-xs font-medium text-foreground">
                  {words.name}
                </label>
                <Input
                  id="profile-name"
                  maxLength={60}
                  placeholder={copy.personal}
                  value={nameEdit?.value ?? profile.name}
                  disabled={saving || readOnlyViewAs}
                  onChange={event => {
                    clearFeedback()
                    setNameEdit({ original: nameEdit?.original ?? profile.name, value: event.target.value })
                  }}
                />
              </div>

              {billingSurface.showCredits && (
                <label className="flex cursor-pointer items-start gap-2.5 text-sm text-foreground">
                  <input
                    type="checkbox"
                    checked={balanceEdit ?? profile.lowBalance}
                    disabled={saving || readOnlyViewAs}
                    onChange={event => {
                      clearFeedback()
                      setBalanceEdit(event.target.checked)
                    }}
                    className="mt-0.5 size-4 rounded border-input accent-primary"
                  />
                  <span className="text-sm leading-relaxed text-muted-foreground">{creditCopy.lowBalanceToggle}</span>
                </label>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button
                  type="submit"
                  disabled={saving || unchanged || conflict || readOnlyViewAs}
                  title={readOnlyViewAs ? words.viewAsReadOnlyTooltip : undefined}
                >
                  {saving ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : readOnlyViewAs ? (
                    <Lock className="size-3.5 shrink-0 opacity-75" aria-hidden="true" />
                  ) : null}
                  <span>{words.save}</span>
                </Button>
                {!unchanged && (
                  <Button type="button" variant="outline" disabled={saving} onClick={cancelEdits}>
                    {getSupportCopy(language).cancel}
                  </Button>
                )}
                {saved && (
                  <span role="status" className="inline-flex items-center gap-1.5 text-xs text-success-ink">
                    <CheckCircle2 className="size-3.5" aria-hidden="true" />
                    <span>{words.saved}</span>
                  </span>
                )}
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {accountCustomization.profileSections?.(workspace)}
    </div>
  )
}
