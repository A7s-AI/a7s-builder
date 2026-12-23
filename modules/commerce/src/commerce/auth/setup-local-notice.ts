import { type locale, messages } from '../messages.ts'

type Locale = ReturnType<typeof locale>

export const LOCAL_SETUP_COMMAND = 'pnpm dev\n# or: node commerce/local.mjs'

/**
 * Exact v1.6.0 `setupLocal` wording across all 8 locales for non-loopback
 * hostnames (e.g. deployed production/preview domains where showing local
 * terminal commands would be misleading if D1 is misconfigured or unreachable).
 */
export const REMOTE_SETUP_LOCAL_COPY: Readonly<Record<Locale, string>> = {
  en: 'Run the local setup command in your project and reopen this page.',
  zh: '在项目目录运行本地设置命令，然后重新打开本页。',
  ja: 'プロジェクトでローカル設定コマンドを実行し、このページを開き直してください。',
  ko: '프로젝트에서 로컬 설정 명령을 실행하고 이 페이지를 다시 여세요.',
  de: 'Führe den lokalen Einrichtungsbefehl im Projekt aus und öffne diese Seite erneut.',
  fr: 'Exécutez la commande de configuration locale dans le projet, puis rouvrez cette page.',
  es: 'Ejecuta el comando de configuración local en el proyecto y vuelve a abrir esta página.',
  pt: 'Execute o comando de configuração local no projeto e reabra esta página.',
}

export interface SetupLocalNotice {
  readonly message: string
  readonly command: string | null
}

/**
 * Returns `true` strictly for local loopback preview hostnames (`localhost`,
 * `127.0.0.1`, or IPv6 loopback `[::1]` / `::1`). Any deployed or unknown
 * hostname returns `false`.
 */
export function isLoopbackSetupHostname(hostname?: string | null): boolean {
  const raw =
    hostname !== undefined
      ? hostname
      : typeof window !== 'undefined'
        ? window.location.hostname
        : null
  if (typeof raw !== 'string') return false
  const normalized = raw.trim().toLowerCase()
  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '[::1]'
  )
}

/**
 * Single shared resolver used by `/sign-in`, `/sign-up`, and `/account` when
 * `/api/commerce/status` reports `status === 'setup'`. Applies identically to
 * new and legacy sites:
 * - On `localhost` / `127.0.0.1`: surfaces runnable local commands (`pnpm dev` /
 *   `node commerce/local.mjs`).
 * - On any other hostname: omits the terminal command block and shows the
 *   non-command v1.6.0 copy across all 8 locales.
 */
export function resolveSetupLocalNotice(lang: Locale, hostname?: string | null): SetupLocalNotice {
  if (isLoopbackSetupHostname(hostname)) {
    return {
      message: messages[lang]?.setupLocal ?? messages.en.setupLocal,
      command: LOCAL_SETUP_COMMAND,
    }
  }
  return {
    message: REMOTE_SETUP_LOCAL_COPY[lang] ?? REMOTE_SETUP_LOCAL_COPY.en,
    command: null,
  }
}
