import { useEffect, useRef, useState, type FormEvent } from 'react'
import { reportCompletion } from './completion'
import { labels, recoveryWords, reviewWords, teamReviewWords } from '../studio/liveWords'
import { clearDrafts, clearRetryDraftsOnly, currentDrafts, rememberDraft, type RetryDraft } from './retry-drafts'
import { ImportBrief } from '../studio/ui'
import {
  buildStudioSignInHref,
  buildStudioTopUpHref,
  draftStorageKey,
  markDraftsPendingReauth,
  reconcileSignedInDrafts,
  useDraft,
} from '../studio/useDraft'
import { translations, type Locale } from '../i18n'
import { ownerCopy } from './owner-copy'
import './owner.css'
import { createAdaptivePoller, summarizeActiveTasks } from './polling'
import {
  computeClockOffsetMs,
  computeElapsedMs,
  describeActiveProgress,
  detectNewlyFinishedTasks,
  estimateMedianDuration,
  formatEstimatedDuration,
  progressCopy,
} from './progress'
import type { MediaConfig, MediaKind, MediaTasksResponse, MediaUsageSummary, MediaView } from './contracts'

const base = '/api/media'
const busyStates = ['reserving', 'queued', 'processing', 'settling', 'releasing']
const finalStates = ['succeeded', 'failed', 'canceled']
const balanceChanged = 'starter:media-balance-changed'
const HISTORY_REFRESH_TIMEOUT_MS = 20_000
const TEAM_REVIEW_TIMEOUT_MS = 10_000

const TOP_UP_COPY: Record<string, { title: string; body: string; topUp: string; pricing: string; login: string }> = {
  en: { title: 'Not enough credits', body: 'Top up your balance to start this generation.', topUp: 'Top up credits', pricing: 'View plans', login: 'Sign in to continue' },
  zh: { title: '积分余额不足', body: '充值积分后即可立即开始本次生成，失败任务会自动释放预占积分。', topUp: '立即充值积分', pricing: '查看套餐', login: '登录后继续' },
  ja: { title: 'クレジットが不足しています', body: 'チャージ後すぐに生成を開始できます。', topUp: 'クレジットをチャージ', pricing: 'プランを見る', login: 'ログインして続行' },
  ko: { title: '크레딧이 부족합니다', body: '충전 후 바로 생성을 시작할 수 있습니다.', topUp: '크레딧 충전', pricing: '요금제 보기', login: '로그인 후 계속' },
  de: { title: 'Nicht genügend Credits', body: 'Lade dein Guthaben auf, um die Generierung zu starten.', topUp: 'Credits aufladen', pricing: 'Tarife ansehen', login: 'Anmelden und fortfahren' },
  fr: { title: 'Crédits insuffisants', body: 'Rechargez votre solde pour lancer la génération.', topUp: 'Recharger des crédits', pricing: 'Voir les offres', login: 'Se connecter' },
  es: { title: 'Créditos insuficientes', body: 'Recarga tu saldo para iniciar la generación.', topUp: 'Recargar créditos', pricing: 'Ver planes', login: 'Iniciar sesión' },
  pt: { title: 'Créditos insuficientes', body: 'Carrega o saldo para iniciar a geração.', topUp: 'Carregar créditos', pricing: 'Ver planos', login: 'Iniciar sessão' },
}
type History = { tasks: MediaView[]; scope: string }
type Usage = MediaUsageSummary

function canCancel(task: MediaView) {
  if (task.teamReview && (task.status !== 'needs_review' || !Number.isSafeInteger(task.units) || task.units <= 0)) return false
  return task.canCancel === true && Boolean(task.taskId) && task.creditState !== 'spent' &&
    task.issue !== 'spent_deliverable_missing' && (task.status === 'processing' || task.status === 'queued' ||
      (task.status === 'needs_review' && task.creditState === 'held'))
}

function sameTeamReview(card: MediaView, task?: MediaView) {
  return task?.teamReview === true && canCancel(task) && task.taskId === card.taskId &&
    task.taskKey === card.taskKey && task.kind === card.kind && task.units === card.units
}

function teamMessage(locale: Locale, units: number, message: 'held' | 'confirm') {
  const team = teamReviewWords[locale]
  return team.amount(units) + (locale === 'zh' || locale === 'ja' ? '' : ' ') + team[message]
}

function recoveryMessage(task: MediaView, locale: Locale, owner: boolean) {
  const words = recoveryWords[locale]
  const { issue, status } = task
  const spent = task.creditState === 'spent' || issue === 'spent_deliverable_missing'
  if (!owner && task.teamReview) {
    if (spent) return words.spent
    if (canCancel(task)) return teamMessage(locale, task.units, 'held')
    return task.creditState === 'released' && (status === 'canceled' || status === 'failed') ? words.returned : words.check
  }
  let reason = ''
  let credit = ''
  if (status === 'needs_review') {
    if (!owner && canCancel(task)) return reviewWords[locale].held
    reason = ['submission_unconfirmed', 'provider_still_running', 'provider_status_unconfirmed'].includes(issue ?? '')
      ? words.checking : words.review
    credit = spent ? words.spent : task.creditState === 'held' ? words.held : words.check
  } else if (status === 'processing' && (issue === 'upstream_busy' || issue === 'poll_throttled')) {
    reason = issue === 'upstream_busy' ? words.busy : words.checking
    credit = words.held
  } else if (status === 'failed' || status === 'releasing' || status === 'canceled') {
    if (issue === 'upstream_rejected') reason = words.declined
    else if (['invalid_asset', 'invalid_asset_host', 'invalid_script', 'composition_failed', 'deliverable_missing',
      'result_expired'].includes(issue ?? '')) reason = words.incomplete
    else if (issue?.startsWith('upstream_') || issue?.startsWith('provider_')) reason = words.unavailable
    else if (issue || status === 'failed') reason = words.unknown + ' ' + (task.taskId ?? task.taskKey)
    if (status !== 'releasing') credit = spent ? words.spent :
      !task.taskId || issue === 'account_deleted' ? words.check : words.returned
  }
  return [reason, owner ? '' : credit].filter(Boolean).join(' ')
}

async function read<T>(response: Response) {
  if (!response.ok) throw new Error(String(response.status))
  return response.json() as Promise<T>
}

async function readTeamReview(task: MediaView, scope: string, controller: AbortController) {
  const { signal } = controller
  // Bound the entire read, including the body, even if the transport ignores abort.
  const stopped = new Promise<null>(resolve => signal.addEventListener('abort', () => resolve(null), { once: true }))
  const timer = window.setTimeout(() => controller.abort(), TEAM_REVIEW_TIMEOUT_MS)
  try {
    const detail = await Promise.race([stopped, fetch(base + '/tasks/' + task.taskId, {
      signal, headers: { 'X-Media-Scope': scope },
    }).then(read<MediaView>)])
    return signal.aborted ? null : detail
  } catch { return null }
  finally { window.clearTimeout(timer) }
}

export function MediaStudio({ config, kind, locale, analytics }: {
  config: MediaConfig; kind: MediaKind; locale: Locale; analytics?: string
}) {
  const words = labels[locale]
  const pCopy = progressCopy[locale] ?? progressCopy.en
  const recovery = recoveryWords[locale]
  const text = translations[locale]
  const names = { 'launch-assistant': text.workspace, image: text.image, video: text.video, tts: text.voice, 'agent-api': text.agent }
  const topUpLabels = TOP_UP_COPY[locale] ?? TOP_UP_COPY.en!
  const returnPath = typeof window !== 'undefined' && window.location.pathname.startsWith('/') && !window.location.pathname.startsWith('//')
    ? window.location.pathname + window.location.search
    : '/studio'
  const loginHref = buildStudioSignInHref(returnPath, locale)
  const topUpHref = buildStudioTopUpHref(returnPath, locale)
  const [load, setLoad] = useState<'loading' | 'login' | 'runError' | null>('loading')
  const activeScope = useRef<string | null>(null)
  const [activeScopeState, setActiveScopeState] = useState<string | null>(null)
  const owner = config.ownerFirstRun ? ownerCopy(locale) : null
  const scopedDraftKey = activeScopeState ? draftStorageKey(activeScopeState, kind) : null
  const {
    value: intro,
    setValue: setIntro,
    clear: clearIntroDraft,
    flush: flushIntroDraft,
  } = useDraft(scopedDraftKey, { enabled: Boolean(scopedDraftKey) })
  const [music, setMusic] = useState(false)
  const [history, setHistory] = useState<History | null>(null)
  const [drafts, setDrafts] = useState<RetryDraft[]>([])
  const [usage, setUsage] = useState<Usage | null>(null)
  const [busy, setBusy] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [nowTick, setNowTick] = useState(() => Date.now())
  const [completionBanner, setCompletionBanner] = useState<string | null>(null)
  const [notifyOptIn, setNotifyOptIn] = useState(false)
  const [notifySupported, setNotifySupported] = useState(false)
  const [notifyDenied, setNotifyDenied] = useState(false)
  const [error, setError] = useState<'runError' | 'unknown' | 'ownerCode' | 'ownerCodeUsed' | 'ownerPending' | 'reviewChanged' | null>(null)
  const [transientLoadError, setTransientLoadError] = useState(false)
  const [errorStatus, setErrorStatus] = useState<number | null>(null)
  const [copied, setCopied] = useState(false)
  const [ownerCode, setOwnerCode] = useState('')
  const [approved, setApproved] = useState(false)
  const pending = useRef<{ key: string; fingerprint: string; retryOf?: string } | null>(null)
  const generation = useRef(0)
  const activeRefresh = useRef<{ controller: AbortController; promise: Promise<void> } | null>(null)
  const submitting = useRef(false)
  const canceling = useRef(false)
  const reviewCheck = useRef<AbortController | null>(null)
  const balanceChannel = useRef<BroadcastChannel | null>(null)
  const lastRead = useRef<History | null>(null)
  const firstSeenAt = useRef<Map<string, number>>(new Map())
  const originalTitleRef = useRef<string | null>(null)
  const notifyOptInRef = useRef(false)
  const clockOffsetMsRef = useRef(0)
  const pollStateRef = useRef<{
    hasActive: boolean
    earliestActiveCreatedAt: number | null
    needsInitialRecovery: boolean
    paused: boolean
    retryOnFocusWhenPaused: boolean
  }>({
    hasActive: false,
    earliestActiveCreatedAt: null,
    needsInitialRecovery: false,
    paused: false,
    retryOnFocusWhenPaused: false,
  })
  const pollerRef = useRef<ReturnType<typeof createAdaptivePoller> | null>(null)
  const units = config.units[kind]
  const running = Boolean(owner && history?.tasks.some(task => !finalStates.includes(task.status)))
  const hasBusyTask = Boolean(history?.tasks.some(task => busyStates.includes(task.status)))

  function broadcastBalanceChanged() {
    // Only invalidate. Each tab reads its own authenticated history and balance.
    if (balanceChannel.current) balanceChannel.current.postMessage(null)
    else {
      try { localStorage.setItem(balanceChanged, crypto.randomUUID()) } catch { /* Polling remains available. */ }
    }
  }

  function stopReviewCheck() {
    reviewCheck.current?.abort()
    reviewCheck.current = null
  }

  function resetScope(next: string | null, options?: { preserveDraftsForSameAccountReauth?: boolean }) {
    const preserveReauth = Boolean(options?.preserveDraftsForSameAccountReauth && !next)
    const switchingAccounts = Boolean(activeScope.current && next && activeScope.current !== next)
    if (preserveReauth) {
      // Flush freshly typed keystrokes and preserve owner-scoped drafts for same-account re-auth after 401.
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('starter:studio-expiring'))
      flushIntroDraft()
      clearRetryDraftsOnly()
      const transitionedToExpired = markDraftsPendingReauth()
      if (transitionedToExpired && typeof window !== 'undefined') {
        window.dispatchEvent(new Event('starter:studio-expired'))
      }
      setDrafts([])
    } else if (!next || switchingAccounts) {
      clearDrafts()
      setDrafts([])
    }
    if (activeScope.current !== next) {
      stopReviewCheck()
      pending.current = null
      firstSeenAt.current.clear()
      setCompletionBanner(null)
      if (typeof document !== 'undefined' && originalTitleRef.current !== null) {
        document.title = originalTitleRef.current
        originalTitleRef.current = null
      }
      if (!preserveReauth && (!next || switchingAccounts)) {
        clearIntroDraft()
      }
      if (next) {
        reconcileSignedInDrafts({ targetScope: next })
      }
      setMusic(false)
      setApproved(false)
      setError(null)
      setTransientLoadError(false)
      setErrorStatus(null)
      activeScope.current = next
      setActiveScopeState(next)
    }
  }

  function refresh(signal?: AbortSignal, options?: { force?: boolean }) {
    if (!options?.force && activeRefresh.current && !activeRefresh.current.controller.signal.aborted) {
      return activeRefresh.current.promise
    }
    if (activeRefresh.current) {
      activeRefresh.current.controller.abort()
      activeRefresh.current = null
    }
    const requestController = new AbortController()
    const promise = loadHistory(signal, requestController).finally(() => {
      if (activeRefresh.current?.controller === requestController) activeRefresh.current = null
    })
    activeRefresh.current = { controller: requestController, promise }
    return promise
  }

  async function loadHistory(parentSignal: AbortSignal | undefined, requestController: AbortController) {
    const request = ++generation.current
    const onParentAbort = () => {
      if (activeRefresh.current?.controller === requestController) activeRefresh.current = null
      requestController.abort()
    }
    if (parentSignal?.aborted) {
      requestController.abort()
      return
    }
    parentSignal?.addEventListener('abort', onParentAbort, { once: true })
    let timedOut = false
    const { signal } = requestController
    const stopped = new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(new Error(timedOut ? 'timeout' : 'aborted')), { once: true })
    })
    const timer = window.setTimeout(() => {
      timedOut = true
      requestController.abort()
    }, HISTORY_REFRESH_TIMEOUT_MS)
    try {
      const response = await Promise.race([
        stopped,
        fetch(base + '/tasks?include=usage', { signal }),
      ])
      if (!response.ok) throw new Error(String(response.status))
      const list = await Promise.race([stopped, response.json() as Promise<MediaTasksResponse>])
      const receivedAt = Date.now()
      clockOffsetMsRef.current = computeClockOffsetMs(list.serverNow, response.headers.get('Date'), receivedAt)
      if (parentSignal?.aborted || signal.aborted || request !== generation.current) return
      if (activeScope.current !== list.scope) {
        resetScope(list.scope)
        setHistory(null)
        setUsage(null)
      }
      const totals = list.usage ?? await Promise.race([stopped, fetch(base + '/usage', {
        signal, headers: { 'X-Media-Scope': list.scope },
      }).then(read<Usage>)])
      if (!parentSignal?.aborted && !signal.aborted && request === generation.current) {
        setDrafts(currentDrafts(list.scope, list.tasks))
        setLoad(null)
        setTransientLoadError(false)
        if ((owner || pending.current?.retryOf) && list.tasks.some(task => task.taskKey === pending.current?.key)) {
          pending.current = null
          setApproved(false)
        }
        if (lastRead.current?.scope === list.scope) {
          const previous = new Map(lastRead.current.tasks.map(task => [task.taskKey, task]))
          if (analytics) {
            for (const task of list.tasks) reportCompletion(previous.get(task.taskKey), task, analytics)
          }
          const newlyFinished = detectNewlyFinishedTasks(lastRead.current.tasks, list.tasks)
          const firstFinished = newlyFinished.succeeded[0] ?? newlyFinished.failed[0]
          if (firstFinished) {
            const isFailed = firstFinished.status === 'failed'
            const label = names[firstFinished.kind]
            const bannerText = isFailed ? pCopy.failedNotice(label) : pCopy.completedNotice(label)
            const titleText = isFailed ? pCopy.failedTitle(label) : pCopy.completedTitle(label)
            setCompletionBanner(bannerText)
            if (typeof document !== 'undefined' && (document.hidden || document.visibilityState === 'hidden')) {
              if (originalTitleRef.current === null) {
                originalTitleRef.current = document.title
              }
              document.title = titleText
            }
            if (
              notifyOptInRef.current &&
              typeof Notification !== 'undefined' &&
              Notification.permission === 'granted'
            ) {
              try {
                new Notification(titleText, { body: bannerText })
              } catch {
                // Notification delivery is best-effort.
              }
            }
          }
        }
        const calibratedNow = receivedAt + clockOffsetMsRef.current
        for (const task of list.tasks) {
          if (!firstSeenAt.current.has(task.taskKey)) {
            firstSeenAt.current.set(task.taskKey, task.createdAt ?? calibratedNow)
          }
        }
        const summary = summarizeActiveTasks(list.tasks)
        pollStateRef.current = {
          hasActive: summary.hasActive,
          earliestActiveCreatedAt: summary.earliestActiveCreatedAt,
          needsInitialRecovery: false,
          paused: false,
          retryOnFocusWhenPaused: false,
        }
        const normalizedHistory: History = { tasks: list.tasks, scope: list.scope }
        lastRead.current = normalizedHistory
        setHistory(normalizedHistory)
        setUsage(totals)
      }
    } catch (error) {
      if (parentSignal?.aborted || request !== generation.current) return
      if (signal.aborted && !timedOut) return
      const statusCode = error instanceof Error ? error.message : ''
      const signedOut = statusCode === '401'
      const authOrScopeFailure = signedOut || statusCode === '403' || statusCode === '409'
      if (authOrScopeFailure) {
        setLoad(signedOut ? 'login' : 'runError')
        resetScope(null, { preserveDraftsForSameAccountReauth: signedOut })
        pollStateRef.current = {
          hasActive: false,
          earliestActiveCreatedAt: null,
          needsInitialRecovery: false,
          paused: true,
          retryOnFocusWhenPaused: !signedOut,
        }
        // A later successful retry must not revive a check that lost its list.
        reviewCheck.current?.abort()
        lastRead.current = null
        setHistory(null)
        setUsage(null)
      } else {
        // Keep previously loaded tasks and usage visible across transient 5xx, network, or timeout errors
        // and let adaptive polling recover automatically. Abort any pending team-review check so confirmation
        // never proceeds against a failed refresh.
        reviewCheck.current?.abort()
        if (lastRead.current) {
          setTransientLoadError(true)
        } else {
          setLoad('runError')
        }
        pollStateRef.current = {
          ...pollStateRef.current,
          needsInitialRecovery: true,
          paused: false,
          retryOnFocusWhenPaused: false,
        }
      }
    } finally {
      window.clearTimeout(timer)
      parentSignal?.removeEventListener('abort', onParentAbort)
    }
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: refresh is recreated on render; effect is keyed on accountReady/locale/owner mode
  useEffect(() => {
    if (!config.accountReady) return
    const controller = new AbortController()
    const poller = createAdaptivePoller({
      refresh: options => refresh(controller.signal, options),
      getState: () => ({
        ...pollStateRef.current,
        hidden: typeof document !== 'undefined' && (document.hidden || document.visibilityState === 'hidden'),
      }),
      now: () => Date.now() + clockOffsetMsRef.current,
    })
    pollerRef.current = poller
    void poller.triggerNow()
    const changed = 'starter:account-changed'
    const isSignInEvent = (event?: Event) => {
      if (typeof MessageEvent !== 'undefined' && event instanceof MessageEvent) return event.data === 'sign-in'
      if (typeof CustomEvent !== 'undefined' && event instanceof CustomEvent) return event.detail === 'sign-in'
      if (typeof StorageEvent !== 'undefined' && event instanceof StorageEvent) {
        return typeof event.newValue === 'string' && event.newValue.startsWith('sign-in:')
      }
      return false
    }
    const invalidate = (event?: Event) => {
      const signIn = isSignInEvent(event)
      // Always clear visible private state immediately to prevent flashing prior drafts before server verification.
      setLoad('loading')
      resetScope(null, { preserveDraftsForSameAccountReauth: signIn })
      setHistory(null)
      setUsage(null)
      lastRead.current = null
      pollStateRef.current = {
        hasActive: false,
        earliestActiveCreatedAt: null,
        needsInitialRecovery: false,
        paused: false,
        retryOnFocusWhenPaused: false,
      }
      void poller.triggerNow({ force: true })
    }
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(changed)
    const syncBalance = () => { void poller.triggerNow() }
    balanceChannel.current = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(balanceChanged)
    balanceChannel.current?.addEventListener('message', syncBalance)
    const storage = (event: StorageEvent) => {
      if (event.key === changed) invalidate(event)
      if (event.key === balanceChanged) syncBalance()
    }
    channel?.addEventListener('message', invalidate)
    window.addEventListener(changed, invalidate)
    window.addEventListener('storage', storage)
    const restoreTitleIfVisible = () => {
      if (typeof document === 'undefined') return
      if (!document.hidden && document.visibilityState === 'visible' && originalTitleRef.current !== null) {
        document.title = originalTitleRef.current
        originalTitleRef.current = null
      }
    }
    const onVisibility = () => {
      restoreTitleIfVisible()
      poller.handleVisibilityChange()
    }
    const onFocus = () => {
      restoreTitleIfVisible()
      poller.handleFocus()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onFocus)
    return () => {
      stopReviewCheck()
      poller.dispose()
      if (pollerRef.current === poller) pollerRef.current = null
      if (typeof document !== 'undefined' && originalTitleRef.current !== null) {
        document.title = originalTitleRef.current
        originalTitleRef.current = null
      }
      controller.abort()
      channel?.close()
      balanceChannel.current?.close()
      balanceChannel.current = null
      window.removeEventListener(changed, invalidate)
      window.removeEventListener('storage', storage)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', onFocus)
    }
  }, [config.accountReady, analytics, locale, config.ownerFirstRun])

  useEffect(() => {
    if (typeof Notification === 'undefined') return
    setNotifySupported(true)
    setNotifyDenied(Notification.permission === 'denied')
  }, [])

  useEffect(() => {
    if (!hasBusyTask) return
    setNowTick(Date.now())
    const id = window.setInterval(() => setNowTick(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [hasBusyTask])

  async function toggleNotifications() {
    if (typeof Notification === 'undefined') return
    if (notifyOptIn) {
      notifyOptInRef.current = false
      setNotifyOptIn(false)
      return
    }
    if (Notification.permission === 'granted') {
      notifyOptInRef.current = true
      setNotifyOptIn(true)
      return
    }
    if (Notification.permission === 'denied') {
      setNotifyDenied(true)
      return
    }
    try {
      const result = await Notification.requestPermission()
      if (result === 'granted') {
        notifyOptInRef.current = true
        setNotifyOptIn(true)
      } else if (result === 'denied') {
        setNotifyDenied(true)
      }
    } catch {
      // Permission request cancelled or unsupported.
    }
  }

  function edit(draft?: RetryDraft) {
    if (busy || submitting.current || pending.current || running) return
    if (draft && (draft.scope !== activeScope.current || draft.kind !== kind)) return
    if (draft) {
      setIntro(draft.intro)
      setMusic(draft.music && config.services.music)
    }
    setApproved(false)
    document.getElementById('media-brief')?.focus()
  }

  async function generate(event?: FormEvent, draft?: RetryDraft) {
    event?.preventDefault()
    const description = draft?.intro ?? intro
    if (!units || !history || !description.trim() || busy || submitting.current || (owner && !approved)) return
    const scope = history.scope
    if (scope !== activeScope.current) return
    if (draft && (owner || draft.scope !== scope || draft.kind !== kind ||
        (pending.current && pending.current.retryOf !== draft.taskKey) ||
        !window.confirm(words.generate + ' · ' + units + ' ' + words.credits + '?'))) return
    const input = { kind, intro: description.normalize('NFC').trim(), music: kind === 'launch-assistant' && (draft?.music ?? music) }
    const fingerprint = JSON.stringify([history.scope, input])
    setErrorStatus(null)
    if (pending.current && pending.current.fingerprint !== fingerprint) {
      setError('unknown')
      return
    }
    const taskKey = pending.current?.key ?? crypto.randomUUID()
    submitting.current = true
    pending.current = { key: taskKey, fingerprint, retryOf: draft?.taskKey }
    rememberDraft(scope, taskKey, input)
    setBusy(true)
    setIsSubmitting(true)
    setError(null)
    try {
      const prior = await fetch(base + '/tasks?taskKey=' + taskKey, { headers: { 'X-Media-Scope': history.scope } })
      if (scope !== activeScope.current) return
      if (!prior.ok) {
        if (prior.status !== 404) throw new Error(String(prior.status))
        const submitted = await fetch(base + '/tasks', {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Media-Scope': history.scope },
          body: JSON.stringify({ ...input, taskKey, ...(owner ? { confirmOwnerSpend: true } : { confirmUnits: units }) }),
        })
        if (scope !== activeScope.current) return
        if (!submitted.ok && submitted.status < 500) {
          pending.current = null
          setErrorStatus(submitted.status)
          setError(owner && submitted.status === 409 ? 'ownerPending' : 'runError')
          return
        }
        await read<MediaView>(submitted)
      }
      if (scope !== activeScope.current) return
      pending.current = null
      if (!draft) clearIntroDraft()
      setApproved(false)
      broadcastBalanceChanged()
    } catch {
      if (scope === activeScope.current) setError('unknown')
    } finally {
      await (pollerRef.current ? pollerRef.current.triggerNow({ force: true }) : refresh(undefined, { force: true }))
      submitting.current = false
      setIsSubmitting(false)
      setBusy(false)
    }
  }

  async function changeOwnerSession(signIn: boolean) {
    if (!owner || busy) return
    setBusy(true)
    setError(null)
    try {
      const response = await fetch(base + '/owner-session', signIn ? {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: ownerCode.trim() }),
      } : { method: 'DELETE' })
      if (!response.ok) {
        setError(response.status === 401 ? 'ownerCode' : response.status === 409 ? 'ownerCodeUsed' : 'runError')
        return
      }
      setOwnerCode('')
      if (!signIn) resetScope(null)
      setApproved(false)
      pending.current = null
      await (pollerRef.current ? pollerRef.current.triggerNow({ force: true }) : refresh(undefined, { force: true }))
    } catch { setError('runError') }
    finally { setBusy(false) }
  }

  async function cancel(task: MediaView) {
    if (!history || busy || canceling.current || history.scope !== activeScope.current || !canCancel(task)) return
    if (task.status === 'needs_review' && !owner && !task.teamReview && !window.confirm(reviewWords[locale].confirm)) return
    canceling.current = true
    setBusy(true)
    setError(null)
    let submitted = false
    try {
      if (task.teamReview) {
        setErrorStatus(null)
        const controller = new AbortController()
        reviewCheck.current = controller
        const current = await readTeamReview(task, history.scope, controller)
        if (reviewCheck.current !== controller || history.scope !== activeScope.current) return
        reviewCheck.current = null
        if (!current || !lastRead.current) { setError('runError'); return }
        const latest = lastRead.current.tasks.find(item => item.taskId === task.taskId)
        if (!sameTeamReview(task, current) || !sameTeamReview(task, latest)) {
          setError('reviewChanged')
          return
        }
        if (!window.confirm(teamMessage(locale, current.units, 'confirm') + '\n' + current.taskId)) return
      }
      submitted = true
      const response = await fetch(base + '/tasks/' + task.taskId + '/cancel', {
        method: 'POST', headers: { 'X-Media-Scope': history.scope },
      }).catch(() => null)
      if (!response?.ok) {
        if (history.scope === activeScope.current) setError('runError')
      } else {
        broadcastBalanceChanged()
      }
    } finally {
      if (submitted) await (pollerRef.current ? pollerRef.current.triggerNow({ force: true }) : refresh(undefined, { force: true }))
      else if (history.scope === activeScope.current) void (pollerRef.current ? pollerRef.current.triggerNow() : refresh())
      canceling.current = false
      setBusy(false)
    }
  }

  async function copyGuide() {
    try {
      const response = await fetch('/agent.md')
      if (!response.ok) throw new Error()
      await navigator.clipboard.writeText(await response.text())
      setCopied(true)
    } catch { setError('runError') }
  }

  return <section id="tasks" className={owner ? 'live-studio owner-media' : 'panel live-studio'}>
    <div className="panel-heading"><h2>{owner?.title ?? words.heading}</h2>
      {owner ? <div><a href="/?sample=1">{owner.sample}</a>
        {history && <button type="button" className="text-button" disabled={busy}
          onClick={() => void changeOwnerSession(false)}>{owner.signOut}</button>}
      </div> : config.accountReady && <div><a href={'/account?lang=' + locale}>{words.account}</a>
        {config.external && <><a href="/agent.md">{words.guide}</a>
          <button type="button" className="text-button" onClick={copyGuide}>{copied ? words.copied : words.copy}</button></>}
      </div>}
    </div>
    {!units ? <p>{owner?.unavailable ?? words.closed}</p> : !history ? !owner && load === 'login' ? (
      <div className="space-y-3 rounded-[var(--radius-card)] border border-border bg-card p-5 text-center">
        <p role="status" className="text-sm text-muted-foreground">{words.login}</p>
        <a className="primary inline-flex items-center justify-center rounded-[var(--radius-button)] px-5 py-2.5 text-sm font-medium" href={loginHref}>{topUpLabels.login}</a>
      </div>
    ) : owner && load === 'login' ? <form onSubmit={event => {
      event.preventDefault()
      void changeOwnerSession(true)
    }}>
      <label htmlFor="media-owner-code">{owner.code}</label>
      <input type="password" id="media-owner-code" autoComplete="off" required maxLength={64}
        value={ownerCode} disabled={busy} onChange={event => setOwnerCode(event.target.value)} />
      <button type="submit" className="primary" disabled={busy || !ownerCode.trim()}>{owner.signIn}</button>
    </form> : <p role="status">{words[load ?? 'loading']}
      {load === 'runError' && <button type="button" className="text-button" onClick={() => void (pollerRef.current ? pollerRef.current.triggerNow({ force: true }) : refresh(undefined, { force: true }))}>{words.retry}</button>}</p> : running ? <p role="status">{owner?.busy}</p> : <form onSubmit={generate}>
      <label htmlFor="media-brief">{owner?.brief ?? words.brief}</label>
      <textarea id="media-brief" value={intro} required maxLength={500} rows={3} disabled={busy}
        onChange={event => setIntro(event.target.value)} />
      {kind === 'launch-assistant' && config.services.music && <label className="media-music">
        <input type="checkbox" checked={music} onChange={event => setMusic(event.target.checked)} disabled={busy} /> {owner?.music ?? words.music}
      </label>}
      {owner && <><p>{owner.estimate}</p><label className="owner-approve">
        <input type="checkbox" required checked={approved} disabled={busy} onChange={event => setApproved(event.target.checked)} />
        {owner.allow}</label></>}
      <div className="tools">
        <ImportBrief locale={locale} limit={500} change={setIntro} disabled={busy} />
        <button type="submit" className="primary" aria-busy={busy} disabled={busy || !intro.trim() || Boolean(owner && !approved)}>
        {isSubmitting ? pCopy.submitting : (owner?.run ?? <>{words.generate} · {units} {words.credits}</>)}</button>
      </div>
    </form>}
    {errorStatus === 402 && !owner ? (
      <div role="alert" className="rounded-[var(--radius-card)] border border-primary/30 bg-primary/8 p-4 space-y-3">
        <p className="font-medium text-foreground">{topUpLabels.title}</p>
        <p className="text-xs text-muted-foreground">{topUpLabels.body}</p>
        <div className="flex flex-wrap items-center gap-2.5">
          <a className="primary inline-flex items-center justify-center rounded-[var(--radius-button)] px-4 py-2.5 text-sm font-medium" href={topUpHref}>{topUpLabels.topUp}</a>
          <a className="inline-flex items-center rounded-[var(--radius-button)] border border-border px-4 py-2 text-xs font-medium text-foreground" href={`/pricing?lang=${encodeURIComponent(locale)}`}>{topUpLabels.pricing}</a>
        </div>
      </div>
    ) : error ? <p className="error" role="alert">{error === 'reviewChanged' ? teamReviewWords[locale].changed :
      error === 'ownerCode' ? owner?.wrongCode : error === 'ownerCodeUsed' ? owner?.usedCode :
      error === 'ownerPending' ? owner?.busy : error === 'unknown' ? owner?.unknown ?? words.unknown : owner?.error ?? words.runError}</p>
      : transientLoadError ? <p className="error" role="alert">{owner?.error ?? words.runError}</p> : null}
    {completionBanner && (
      <div
        role="status"
        data-media-completion-banner="true"
        className="flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-border bg-card px-4 py-2.5 text-sm text-foreground shadow-xs"
      >
        <span>{completionBanner}</span>
        <button
          type="button"
          className="text-button text-[12px]"
          onClick={() => setCompletionBanner(null)}
        >
          {pCopy.dismiss}
        </button>
      </div>
    )}
    {usage && !owner && <p aria-live="polite">{words.reserved} {usage.reservedUnits} · {words.settled} {usage.settledUnits}
      {usage.availableUnits !== undefined && <> · {words.available} {usage.availableUnits}</>}</p>}
    {history && <section>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3>{owner?.results ?? words.current}</h3>
        {hasBusyTask && notifySupported && !notifyDenied && (
          <button
            type="button"
            data-media-notify-toggle="true"
            aria-pressed={notifyOptIn}
            className="text-button text-[12px]"
            onClick={() => void toggleNotifications()}
          >
            {notifyOptIn ? pCopy.notifyEnabled : pCopy.notifyEnable}
          </button>
        )}
      </div>
      {!history.tasks.length && <p>{words.empty}</p>}
      {history.tasks.map(task => {
        const draft = task.teamReview ? undefined : drafts.find(item =>
          item.scope === history.scope && item.kind === task.kind && item.taskKey === task.taskKey)
        const preview = draft && Array.from(draft.intro)
        const message = recoveryMessage(task, locale, Boolean(owner))
        const spent = task.creditState === 'spent' || task.issue === 'spent_deliverable_missing'
        const locked = busy || running || Boolean(pending.current && pending.current.retryOf !== task.taskKey)
        const film = task.assets.find(file => file.asset === 'film')
        const image = task.assets.find(file => file.asset === 'image')
        const voice = task.assets.find(file => file.asset === 'voice')
        const captions = task.assets.find(file => file.asset === 'captions')
        const isBusyTask = busyStates.includes(task.status)
        const fallbackStartedAt = firstSeenAt.current.get(task.taskKey) ?? (nowTick + clockOffsetMsRef.current)
        const elapsedMs = computeElapsedMs(task.createdAt, fallbackStartedAt, nowTick, clockOffsetMsRef.current)
        const progress = isBusyTask ? describeActiveProgress(task, elapsedMs, locale) : null
        const typicalDuration = isBusyTask
          ? formatEstimatedDuration(estimateMedianDuration(history.tasks, task.kind), locale)
          : null
        const status = owner ? ({ succeeded: owner.ready, failed: owner.failed, canceled: owner.canceled,
          needs_review: owner.reconcile } as Partial<Record<MediaView['status'], string>>)[task.status] ?? owner.pending
          : words.states[task.status]
        return <article className="media-task" key={task.taskKey}>
          <div>{owner ? status : <><strong>{names[task.kind]}</strong> · {status}</>}
            {isBusyTask && task.totalSteps > 1 && <> · {task.completedSteps}/{task.totalSteps}</>}</div>
          {progress && (
            <div className="mt-2 space-y-1.5" data-media-progress="true" data-media-single-step={progress.isSingleStep ? 'true' : 'false'}>
              <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                {...(progress.percent !== null ? { 'aria-valuenow': progress.percent } : {})}
                aria-label={progress.stepLabel}
                className="h-1 w-full overflow-hidden rounded-full bg-muted"
              >
                <div
                  className={progress.isSingleStep
                    ? 'h-full rounded-full bg-primary a7s-progress-indeterminate'
                    : 'h-full rounded-full bg-primary transition-[width] duration-500 ease-out'}
                  style={progress.percent !== null ? { width: `${progress.percent}%` } : undefined}
                />
              </div>
              <p className="text-[12px] leading-relaxed text-foreground/85 tabular-nums">
                {progress.summaryLine}
                {typicalDuration ? ` · ${typicalDuration}` : ''}
              </p>
              <p className="text-[12px] leading-relaxed text-muted-foreground">
                {pCopy.canLeave}
              </p>
            </div>
          )}
          {preview && <div className="media-preview">{preview.slice(0, 60).join('')}{preview.length > 60 && '…'}</div>}
          {task.teamReview && <div className="media-preview">{teamReviewWords[locale].task} · <bdi>{task.taskId}</bdi></div>}
          {message && <div className="media-reason">{message}</div>}
          {task.status === 'failed' && !spent && kind === task.kind && units && <div className="media-retry">
            {draft && !owner && (!draft.music || config.services.music) &&
              <button type="button" className="text-button" disabled={locked}
                onClick={() => void generate(undefined, draft)}>{recovery.original} · {units} {words.credits}</button>}
            <button type="button" className="text-button" disabled={locked || Boolean(pending.current)}
              onClick={() => edit(draft)}>{draft ? recovery.edit : recovery.refill}</button>
          </div>}
          {canCancel(task) &&
            <button type="button" className="text-button" disabled={busy} onClick={() => void cancel(task)}
              aria-label={task.teamReview ? [words.cancel, teamReviewWords[locale].amount(task.units),
                teamReviewWords[locale].task, task.taskId].join(' · ') : undefined}>{owner?.close ?? words.cancel}</button>}
          {!film && image && <img src={image.path} alt={text.image} loading="lazy" />}
          {!film && voice && <audio controls preload="none" src={voice.path} aria-label={text.voice}>
            <track kind="captions" src={captions?.path} label={text.captions} />
          </audio>}
          {film && <video controls playsInline preload="none" src={film.path}>
            <track kind="captions" src={captions?.path} label={text.captions} />
          </video>}
          {task.assets.length > 0 && <ul className="media-links">{task.assets.map(file =>
            <li key={file.asset}><a download={file.file} href={file.path + '?download'}>{file.file} ↓</a></li>)}</ul>}
        </article>
      })}
    </section>}
  </section>
}
