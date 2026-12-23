import type { Locale } from '../i18n'

export interface ProgressTaskLike {
  readonly taskKey?: string
  readonly kind?: string
  readonly status: string
  readonly completedSteps?: number
  readonly totalSteps?: number
  readonly createdAt?: number
  readonly completedAt?: number
}

export interface ProgressLocaleCopy {
  readonly submitting: string
  readonly canLeave: string
  readonly notifyEnable: string
  readonly notifyEnabled: string
  readonly dismiss: string
  readonly stepOf: (current: number, total: number) => string
  readonly elapsed: (clock: string) => string
  readonly usuallyMinutes: (min: number, max: number) => string
  readonly usuallySeconds: (seconds: number) => string
  readonly completedTitle: (name: string) => string
  readonly completedNotice: (name: string) => string
  readonly failedTitle: (name: string) => string
  readonly failedNotice: (name: string) => string
  readonly steps: {
    readonly reserving: string
    readonly queued: string
    readonly probe: string
    readonly copy: string
    readonly image: string
    readonly voice: string
    readonly video: string
    readonly render: string
    readonly settling: string
    readonly releasing: string
    readonly processing: string
  }
}

export const progressCopy: Record<Locale, ProgressLocaleCopy> = {
  en: {
    submitting: 'Submitting…',
    canLeave: 'You can leave this page — your result will stay here when it finishes.',
    notifyEnable: 'Notify when done',
    notifyEnabled: 'Notifications on',
    dismiss: 'Dismiss',
    stepOf: (current, total) => `Step ${current} of ${total}`,
    elapsed: clock => `Elapsed ${clock}`,
    usuallyMinutes: (min, max) => `Usually ${min}–${max} min`,
    usuallySeconds: sec => `Usually ~${sec}s`,
    completedTitle: name => `✓ ${name} ready`,
    completedNotice: name => `✓ ${name} is finished and ready below.`,
    failedTitle: name => `✕ ${name} failed`,
    failedNotice: name => `✕ ${name} failed. Check the reason and retry below.`,
    steps: {
      reserving: 'Preparing task',
      queued: 'Waiting in queue',
      probe: 'Preparing studio renderer',
      copy: 'Writing launch copy',
      image: 'Painting poster image',
      voice: 'Generating voiceover',
      video: 'Rendering video scene',
      render: 'Composing final video',
      settling: 'Finalizing files',
      releasing: 'Releasing hold',
      processing: 'Generating',
    },
  },
  zh: {
    submitting: '正在提交…',
    canLeave: '可以离开这个页面，完成后会保留在这里。',
    notifyEnable: '完成后通知我',
    notifyEnabled: '已开启完成通知',
    dismiss: '关闭',
    stepOf: (current, total) => `第 ${current} 步，共 ${total} 步`,
    elapsed: clock => `已用 ${clock}`,
    usuallyMinutes: (min, max) => `通常 ${min}–${max} 分钟`,
    usuallySeconds: sec => `通常约 ${sec} 秒`,
    completedTitle: name => `✓ ${name}已完成`,
    completedNotice: name => `✓ ${name}已完成，可以直接查看或下载。`,
    failedTitle: name => `✕ ${name}失败`,
    failedNotice: name => `✕ ${name}生成失败，可在下方查看原因或重试。`,
    steps: {
      reserving: '正在准备任务',
      queued: '正在排队处理',
      probe: '正在准备渲染环境',
      copy: '正在撰写脚本文案',
      image: '正在画主图',
      voice: '正在合成配音',
      video: '正在生成动态画面',
      render: '正在剪辑合成成片',
      settling: '正在整理成品文件',
      releasing: '正在释放预占积分',
      processing: '正在生成',
    },
  },
  ja: {
    submitting: '送信中…',
    canLeave: 'このページを離れても大丈夫です。完了後ここに残ります。',
    notifyEnable: '完了時に通知',
    notifyEnabled: '完了通知オン',
    dismiss: '閉じる',
    stepOf: (current, total) => `${current} / ${total} ステップ`,
    elapsed: clock => `経過 ${clock}`,
    usuallyMinutes: (min, max) => `通常 ${min}〜${max} 分`,
    usuallySeconds: sec => `通常 約${sec}秒`,
    completedTitle: name => `✓ ${name}が完了しました`,
    completedNotice: name => `✓ ${name}が完了しました。下でプレビュー・ダウンロードできます。`,
    failedTitle: name => `✕ ${name}に失敗しました`,
    failedNotice: name => `✕ ${name}の生成に失敗しました。下で理由を確認して再試行できます。`,
    steps: {
      reserving: 'タスクを準備中',
      queued: '順番待ち中',
      probe: 'レンダリング環境を準備中',
      copy: '紹介文を作成中',
      image: 'メイン画像を描画中',
      voice: 'ナレーション音声を生成中',
      video: '映像シーンを生成中',
      render: '最終動画を書き出し中',
      settling: '出力ファイルを整理中',
      releasing: '保留クレジットを返却中',
      processing: '生成中',
    },
  },
  ko: {
    submitting: '제출 중…',
    canLeave: '이 페이지를 떠나도 괜찮습니다. 완료되면 여기에 남아 있습니다.',
    notifyEnable: '완료 시 알림',
    notifyEnabled: '알림 켜짐',
    dismiss: '닫기',
    stepOf: (current, total) => `${total}단계 중 ${current}단계`,
    elapsed: clock => `경과 ${clock}`,
    usuallyMinutes: (min, max) => `보통 ${min}–${max}분`,
    usuallySeconds: sec => `보통 약 ${sec}초`,
    completedTitle: name => `✓ ${name} 완료`,
    completedNotice: name => `✓ ${name} 생성이 완료되었습니다. 아래에서 확인하거나 다운로드하세요.`,
    failedTitle: name => `✕ ${name} 실패`,
    failedNotice: name => `✕ ${name} 생성에 실패했습니다. 아래에서 사유를 확인하고 다시 시도하세요.`,
    steps: {
      reserving: '작업 준비 중',
      queued: '대기열에서 기다리는 중',
      probe: '렌더링 환경 준비 중',
      copy: '소개 문구 작성 중',
      image: '대표 이미지 생성 중',
      voice: '음성 내레이션 생성 중',
      video: '영상 장면 생성 중',
      render: '최종 영상 편집 중',
      settling: '결과 파일 정리 중',
      releasing: '예약 크레딧 반환 중',
      processing: '생성 중',
    },
  },
  de: {
    submitting: 'Wird gesendet…',
    canLeave: 'Du kannst diese Seite verlassen – das Ergebnis bleibt hier gespeichert.',
    notifyEnable: 'Bei Fertigstellung benachrichtigen',
    notifyEnabled: 'Benachrichtigungen aktiv',
    dismiss: 'Schließen',
    stepOf: (current, total) => `Schritt ${current} von ${total}`,
    elapsed: clock => `Dauer ${clock}`,
    usuallyMinutes: (min, max) => `Üblicherweise ${min}–${max} Min.`,
    usuallySeconds: sec => `Üblicherweise ca. ${sec} Sek.`,
    completedTitle: name => `✓ ${name} fertig`,
    completedNotice: name => `✓ ${name} ist fertig und unten bereit zum Ansehen oder Herunterladen.`,
    failedTitle: name => `✕ ${name} fehlgeschlagen`,
    failedNotice: name => `✕ ${name} ist fehlgeschlagen. Prüfe den Grund und versuche es unten erneut.`,
    steps: {
      reserving: 'Aufgabe wird vorbereitet',
      queued: 'In Warteschlange',
      probe: 'Renderer wird vorbereitet',
      copy: 'Text wird erstellt',
      image: 'Hauptbild wird gezeichnet',
      voice: 'Sprachausgabe wird erzeugt',
      video: 'Videoszene wird erstellt',
      render: 'Endgültiges Video wird gerendert',
      settling: 'Dateien werden abgeschlossen',
      releasing: 'Reservierung wird freigegeben',
      processing: 'Wird erstellt',
    },
  },
  fr: {
    submitting: 'Envoi en cours…',
    canLeave: 'Vous pouvez quitter cette page — le résultat restera disponible ici.',
    notifyEnable: 'M’avertir à la fin',
    notifyEnabled: 'Notifications activées',
    dismiss: 'Fermer',
    stepOf: (current, total) => `Étape ${current} sur ${total}`,
    elapsed: clock => `Écoulé ${clock}`,
    usuallyMinutes: (min, max) => `Habituellement ${min}–${max} min`,
    usuallySeconds: sec => `Habituellement ~${sec} s`,
    completedTitle: name => `✓ ${name} terminé`,
    completedNotice: name => `✓ ${name} est prêt ci-dessous.`,
    failedTitle: name => `✕ ${name} a échoué`,
    failedNotice: name => `✕ ${name} a échoué. Vérifiez la raison et réessayez ci-dessous.`,
    steps: {
      reserving: 'Préparation de la tâche',
      queued: 'En file d’attente',
      probe: 'Préparation du rendu',
      copy: 'Rédaction du texte',
      image: 'Création de l’image principale',
      voice: 'Synthèse de la voix off',
      video: 'Génération de la scène vidéo',
      render: 'Montage final de la vidéo',
      settling: 'Finalisation des fichiers',
      releasing: 'Libération des crédits',
      processing: 'Création en cours',
    },
  },
  es: {
    submitting: 'Enviando…',
    canLeave: 'Puedes salir de esta página: el resultado quedará guardado aquí al terminar.',
    notifyEnable: 'Avisarme al terminar',
    notifyEnabled: 'Avisos activados',
    dismiss: 'Cerrar',
    stepOf: (current, total) => `Paso ${current} de ${total}`,
    elapsed: clock => `Transcurrido ${clock}`,
    usuallyMinutes: (min, max) => `Suele tardar ${min}–${max} min`,
    usuallySeconds: sec => `Suele tardar ~${sec} s`,
    completedTitle: name => `✓ ${name} listo`,
    completedNotice: name => `✓ ${name} ha terminado y está disponible abajo.`,
    failedTitle: name => `✕ ${name} falló`,
    failedNotice: name => `✕ ${name} falló. Revisa el motivo y vuelve a intentarlo abajo.`,
    steps: {
      reserving: 'Preparando tarea',
      queued: 'En cola',
      probe: 'Preparando motor de render',
      copy: 'Redactando texto',
      image: 'Creando imagen principal',
      voice: 'Generando locución',
      video: 'Generando escena de vídeo',
      render: 'Componiendo vídeo final',
      settling: 'Finalizando archivos',
      releasing: 'Liberando créditos',
      processing: 'Generando',
    },
  },
  pt: {
    submitting: 'A enviar…',
    canLeave: 'Podes sair desta página — o resultado ficará guardado aqui quando terminar.',
    notifyEnable: 'Avisar ao terminar',
    notifyEnabled: 'Avisos ativos',
    dismiss: 'Fechar',
    stepOf: (current, total) => `Passo ${current} de ${total}`,
    elapsed: clock => `Decorrido ${clock}`,
    usuallyMinutes: (min, max) => `Normalmente ${min}–${max} min`,
    usuallySeconds: sec => `Normalmente ~${sec} s`,
    completedTitle: name => `✓ ${name} pronto`,
    completedNotice: name => `✓ ${name} terminou e já está disponível abaixo.`,
    failedTitle: name => `✕ ${name} falhou`,
    failedNotice: name => `✕ ${name} falhou. Verifica o motivo e tenta novamente abaixo.`,
    steps: {
      reserving: 'A preparar tarefa',
      queued: 'Em fila',
      probe: 'A preparar renderizador',
      copy: 'A escrever texto',
      image: 'A desenhar imagem principal',
      voice: 'A gerar narração',
      video: 'A gerar cena de vídeo',
      render: 'A compor vídeo final',
      settling: 'A finalizar ficheiros',
      releasing: 'A libertar créditos',
      processing: 'A gerar',
    },
  },
}

const LAUNCH_STEP_KEYS: readonly (keyof ProgressLocaleCopy['steps'])[] = [
  'probe',
  'copy',
  'image',
  'voice',
  'voice',
  'voice',
  'video',
  'render',
]

export function formatElapsedClock(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const secStr = String(seconds).padStart(2, '0')
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${secStr}`
  }
  return `${minutes}:${secStr}`
}

export function computeTaskProgressPercent(
  task: Pick<ProgressTaskLike, 'status' | 'completedSteps' | 'totalSteps'>,
): number {
  if (task.status === 'succeeded') return 100
  if (task.status === 'reserving') return 8
  if (task.status === 'queued') return 12
  if (task.status === 'settling') return 94
  if (task.status === 'releasing') return 85
  const total = Math.max(1, task.totalSteps || 1)
  const completed = Math.max(0, Math.min(total, task.completedSteps || 0))
  const ratio = completed / total
  return Math.round(16 + ratio * 74)
}

export function resolveStepLabel(
  task: Pick<ProgressTaskLike, 'kind' | 'status' | 'completedSteps' | 'totalSteps'>,
  locale: Locale,
): string {
  const copy = (progressCopy[locale] ?? progressCopy.en).steps
  if (task.status === 'reserving') return copy.reserving
  if (task.status === 'queued') return copy.queued
  if (task.status === 'settling') return copy.settling
  if (task.status === 'releasing') return copy.releasing

  switch (task.kind) {
    case 'image':
      return copy.image
    case 'video':
      return copy.video
    case 'tts':
      return copy.voice
    case 'agent-api':
      return copy.copy
    case 'launch-assistant': {
      const idx = Math.max(0, Math.min(LAUNCH_STEP_KEYS.length - 1, task.completedSteps || 0))
      const key = LAUNCH_STEP_KEYS[idx] ?? 'processing'
      return copy[key]
    }
    default:
      return copy.processing
  }
}

/**
 * Computes `serverNow - receivedAtMs` so elapsed time stays accurate even when
 * the local device clock is skewed ahead or behind server time.
 */
export function computeClockOffsetMs(
  serverNow: number | undefined,
  responseDateHeader: string | null | undefined,
  receivedAtMs: number,
): number {
  if (typeof serverNow === 'number' && Number.isFinite(serverNow) && serverNow > 0) {
    return serverNow - receivedAtMs
  }
  if (typeof responseDateHeader === 'string' && responseDateHeader.trim()) {
    const parsed = Date.parse(responseDateHeader)
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed - receivedAtMs
    }
  }
  return 0
}

/**
 * Computes elapsed duration using server-calibrated local time (`nowMs + clockOffsetMs`).
 * Falls back to local observation timestamp when `createdAt` is unavailable.
 */
export function computeElapsedMs(
  createdAt: number | undefined,
  fallbackObservedAtMs: number,
  nowMs: number,
  clockOffsetMs = 0,
): number {
  if (typeof createdAt === 'number' && Number.isFinite(createdAt)) {
    return Math.max(0, nowMs + clockOffsetMs - createdAt)
  }
  return Math.max(0, nowMs - fallbackObservedAtMs)
}

export function describeActiveProgress(
  task: Pick<ProgressTaskLike, 'kind' | 'status' | 'completedSteps' | 'totalSteps'>,
  elapsedMs: number,
  locale: Locale,
) {
  const copy = progressCopy[locale] ?? progressCopy.en
  const total = Math.max(1, task.totalSteps || 1)
  const isSingleStep = total <= 1
  const currentStep = Math.min(total, Math.max(1, (task.completedSteps || 0) + 1))
  const stepLabel = resolveStepLabel(task, locale)
  const stepCounter = isSingleStep ? null : copy.stepOf(currentStep, total)
  const elapsedLabel = copy.elapsed(formatElapsedClock(elapsedMs))
  const percent = isSingleStep ? null : computeTaskProgressPercent(task)
  return {
    isSingleStep,
    stepLabel,
    stepCounter,
    elapsedLabel,
    percent,
    summaryLine: stepCounter
      ? `${stepLabel} · ${stepCounter} · ${elapsedLabel}`
      : `${stepLabel} · ${elapsedLabel}`,
  }
}

export type EstimatedDuration =
  | { readonly unit: 'minutes'; readonly min: number; readonly max: number }
  | { readonly unit: 'seconds'; readonly approx: number }

/**
 * Dynamically estimates typical duration from real completed tasks of the same `kind`.
 * Returns `null` when fewer than `minSamples` (default 3) completed samples exist —
 * never fabricates hardcoded time estimates.
 */
export function estimateMedianDuration(
  tasks: readonly Pick<ProgressTaskLike, 'kind' | 'status' | 'createdAt' | 'completedAt'>[],
  kind: string,
  minSamples = 3,
): EstimatedDuration | null {
  const durations: number[] = []
  for (const task of tasks) {
    if (task.kind !== kind || task.status !== 'succeeded') continue
    if (typeof task.createdAt !== 'number' || typeof task.completedAt !== 'number') continue
    const delta = task.completedAt - task.createdAt
    if (delta >= 1_000 && delta <= 60 * 60_000) {
      durations.push(delta)
    }
  }
  if (durations.length < minSamples) return null
  durations.sort((a, b) => a - b)
  const mid = Math.floor(durations.length / 2)
  const medianMs =
    durations.length % 2 === 1
      ? durations[mid]!
      : (durations[mid - 1]! + durations[mid]!) / 2

  if (medianMs < 60_000) {
    return { unit: 'seconds', approx: Math.max(5, Math.round(medianMs / 1000)) }
  }
  const medianMin = medianMs / 60_000
  const low = Math.max(1, Math.floor(medianMin * 0.8))
  const high = Math.max(low + 1, Math.ceil(medianMin * 1.2))
  return { unit: 'minutes', min: low, max: high }
}

export function formatEstimatedDuration(estimate: EstimatedDuration | null, locale: Locale): string | null {
  if (!estimate) return null
  const copy = progressCopy[locale] ?? progressCopy.en
  return estimate.unit === 'minutes'
    ? copy.usuallyMinutes(estimate.min, estimate.max)
    : copy.usuallySeconds(estimate.approx)
}

const NON_TERMINAL: ReadonlySet<string> = new Set([
  'reserving',
  'queued',
  'processing',
  'needs_review',
  'settling',
  'releasing',
])

export function detectNewlyFinishedTasks<T extends { readonly taskKey: string; readonly status: string }>(
  previous: readonly { readonly taskKey: string; readonly status: string }[],
  next: readonly T[],
): { readonly succeeded: T[]; readonly failed: T[] } {
  if (!previous.length) return { succeeded: [], failed: [] }
  const prevByKey = new Map(previous.map(item => [item.taskKey, item.status]))
  const succeeded: T[] = []
  const failed: T[] = []
  for (const task of next) {
    const before = prevByKey.get(task.taskKey)
    if (!before || !NON_TERMINAL.has(before)) continue
    if (task.status === 'succeeded') succeeded.push(task)
    else if (task.status === 'failed') failed.push(task)
  }
  return { succeeded, failed }
}

export function detectNewlyCompletedTasks<T extends { readonly taskKey: string; readonly status: string }>(
  previous: readonly { readonly taskKey: string; readonly status: string }[],
  next: readonly T[],
): T[] {
  return detectNewlyFinishedTasks(previous, next).succeeded
}
