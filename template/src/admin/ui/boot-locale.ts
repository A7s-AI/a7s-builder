import type { Locale } from '../../i18n'

/**
 * Pure, dependency-free Admin locale resolution shared by server SSR and client hydration.
 * Priority: explicit `?lang` -> `a7s_admin_locale` cookie -> site defaultLocale -> document/Accept-Language -> 'en'.
 */
export type AdminBootLocale = 'en' | 'zh'

export const ADMIN_LOCALE_COOKIE = 'a7s_admin_locale'
export const ADMIN_LOCALE_STORAGE_KEY = 'a7s.admin.locale'

export function normalizeBootAdminLocale(raw: unknown): AdminBootLocale | null {
  if (typeof raw !== 'string') return null
  const lower = raw.trim().toLowerCase()
  if (lower === 'zh' || lower.startsWith('zh-')) return 'zh'
  if (lower === 'en' || lower.startsWith('en-')) return 'en'
  return null
}

export function readCookieValue(cookieHeader: string | null | undefined, name: string): string | null {
  if (!cookieHeader) return null
  const prefix = `${name}=`
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim()
    if (trimmed.startsWith(prefix)) {
      try {
        return decodeURIComponent(trimmed.slice(prefix.length))
      } catch {
        return null
      }
    }
  }
  return null
}

function localeFromAcceptLanguage(header: string | null | undefined): AdminBootLocale | null {
  if (!header) return null
  for (const part of header.split(',')) {
    const tag = part.split(';')[0]?.trim().toLowerCase() ?? ''
    if (tag === 'zh' || tag.startsWith('zh-')) return 'zh'
    if (tag === 'en' || tag.startsWith('en-')) return 'en'
  }
  return null
}

export function resolveAdminBootLocale(options: {
  readonly pathname?: string
  readonly search?: string | null
  readonly cookieHeader?: string | null
  readonly acceptLanguage?: string | null
  readonly documentLang?: string | null
  readonly defaultLocale?: string | null
}): AdminBootLocale {
  const rawSearch = options.search ?? ''
  const params = new URLSearchParams(rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch)
  const queryLocale = normalizeBootAdminLocale(params.get('lang'))
  if (queryLocale) return queryLocale

  const cookieLocale = normalizeBootAdminLocale(readCookieValue(options.cookieHeader, ADMIN_LOCALE_COOKIE))
  if (cookieLocale) return cookieLocale

  const siteDefault = normalizeBootAdminLocale(options.defaultLocale)
  if (siteDefault) return siteDefault

  const docLocale = normalizeBootAdminLocale(options.documentLang)
  if (docLocale) return docLocale

  const headerLocale = localeFromAcceptLanguage(options.acceptLanguage)
  if (headerLocale) return headerLocale

  return 'en'
}

let serverAdminLocaleReader: (() => AdminBootLocale | null | undefined) | null = null

/**
 * Registers the server-only AsyncLocalStorage reader (called by server.ts) without importing
 * node:async_hooks into browser bundles, keeping SSR and first client render identical.
 */
export function setServerAdminLocaleReader(
  reader: (() => AdminBootLocale | null | undefined) | null,
): void {
  serverAdminLocaleReader = reader
}

export function readHydratedAdminLocale(fallback: AdminBootLocale = 'en'): AdminBootLocale {
  if (typeof document === 'undefined') {
    return normalizeBootAdminLocale(serverAdminLocaleReader?.()) ?? fallback
  }
  return normalizeBootAdminLocale(document.documentElement.dataset.adminLocale) ?? fallback
}

export function injectAdminLocaleIntoHtml(html: string, locale: AdminBootLocale): string {
  const htmlLang = locale === 'zh' ? 'zh-CN' : 'en'
  const match = /<html\b([^>]*)>/i.exec(html)
  if (!match) return html
  let attrs = match[1] ?? ''
  if (/\blang="[^"]*"/i.test(attrs)) attrs = attrs.replace(/\blang="[^"]*"/i, `lang="${htmlLang}"`)
  else attrs += ` lang="${htmlLang}"`
  if (/\bdata-admin-locale="[^"]*"/i.test(attrs)) {
    attrs = attrs.replace(/\bdata-admin-locale="[^"]*"/i, `data-admin-locale="${locale}"`)
  } else {
    attrs += ` data-admin-locale="${locale}"`
  }
  return html.slice(0, match.index) + `<html${attrs}>` + html.slice(match.index + match[0].length)
}

const SUPPORTED_NOTICE_LOCALES = ['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt'] as const

function normalizeNoticeLocale(raw: unknown): Locale | null {
  if (typeof raw !== 'string') return null
  const lower = raw.trim().toLowerCase()
  if (!lower) return null
  for (const code of SUPPORTED_NOTICE_LOCALES) {
    if (lower === code || lower.startsWith(`${code}-`) || lower.startsWith(`${code}_`)) return code
  }
  return null
}

/**
 * Resolves an 8-language locale for admin operational notices without changing
 * the 2-locale Admin UI switcher or importing React into pure API modules.
 */
export function resolveAdminNoticeLocale(fallback?: string | null): Locale {
  if (typeof window !== 'undefined') {
    const queryLocale = normalizeNoticeLocale(new URLSearchParams(window.location.search).get('lang'))
    if (queryLocale) return queryLocale
  }
  if (typeof document !== 'undefined') {
    const cookieLocale = normalizeNoticeLocale(readCookieValue(document.cookie, ADMIN_LOCALE_COOKIE))
    if (cookieLocale) return cookieLocale
    const domLocale = normalizeNoticeLocale(document.documentElement.dataset.adminLocale)
    if (domLocale) return domLocale
  }
  const siteLocale = normalizeNoticeLocale(fallback)
  if (siteLocale) return siteLocale
  if (typeof document !== 'undefined') {
    const docLang = normalizeNoticeLocale(document.documentElement.lang)
    if (docLang) return docLang
  }
  if (typeof navigator !== 'undefined') {
    const navLocale = normalizeNoticeLocale(navigator.language)
    if (navLocale) return navLocale
  }
  return readHydratedAdminLocale('en')
}

export const ADMIN_REQUEST_ABORTED_MESSAGES: Readonly<Record<Locale, string>> = {
  en: 'The request was canceled. Please try again.',
  zh: '请求已取消，请重试。',
  ja: 'リクエストがキャンセルされました。もう一度お試しください。',
  ko: '요청이 취소되었습니다. 다시 시도해 주세요.',
  de: 'Die Anfrage wurde abgebrochen. Bitte versuche es erneut.',
  fr: 'La demande a été annulée. Veuillez réessayer.',
  es: 'La solicitud se canceló. Inténtalo de nuevo.',
  pt: 'A solicitação foi cancelada. Tente novamente.',
}

export function getRequestAbortedMessage(fallback?: string | null): string {
  return ADMIN_REQUEST_ABORTED_MESSAGES[resolveAdminNoticeLocale(fallback)]
}

export const OFFLINE_REPLY_NAV_BLOCKED_MESSAGES: Readonly<Record<Locale, string>> = {
  en: 'You’re offline and have a queued reply waiting to send. Reconnect before switching pages.',
  zh: '现在没有联网，有回复等待发送，联网后再切换页面',
  ja: '現在オフラインのため、送信待ちの返信があります。再接続してからページを切り替えてください。',
  ko: '현재 오프라인 상태이며 전송 대기 중인 답장이 있습니다. 다시 연결된 후 페이지를 전환해 주세요.',
  de: 'Du bist offline und eine Antwort wartet auf den Versand. Stelle erst wieder eine Verbindung her, bevor du die Seite wechselst.',
  fr: 'Vous êtes hors ligne et une réponse attend d’être envoyée. Reconnectez-vous avant de changer de page.',
  es: 'Estás sin conexión y hay una respuesta pendiente de envío. Vuelve a conectarte antes de cambiar de página.',
  pt: 'Você está offline e há uma resposta aguardando envio. Reconecte-se antes de trocar de página.',
}

export function getOfflineReplyNavBlockedMessage(fallback?: string | null): string {
  return OFFLINE_REPLY_NAV_BLOCKED_MESSAGES[resolveAdminNoticeLocale(fallback)]
}

export const STALE_WRITE_DISCARDED_MESSAGES: Readonly<Record<Locale, string>> = {
  en: 'Account or permissions changed. The result of {count} action(s) was not shown. Please check the corresponding page to confirm.',
  zh: '账号或权限已变化，有 {count} 项操作的结果没有显示，请到对应页面确认',
  ja: 'アカウントまたは権限が変更されたため、{count} 件の操作結果は表示されませんでした。該当ページで確認してください。',
  ko: '계정 또는 권한이 변경되어 {count}건의 작업 결과가 표시되지 않았습니다. 해당 페이지에서 확인해 주세요.',
  de: 'Konto oder Berechtigungen wurden geändert. Das Ergebnis von {count} Aktion(en) wurde nicht angezeigt. Bitte prüfe die entsprechende Seite.',
  fr: 'Le compte ou les autorisations ont changé. Le résultat de {count} action(s) n’a pas été affiché. Veuillez vérifier sur la page correspondante.',
  es: 'La cuenta o los permisos han cambiado. No se mostró el resultado de {count} acción(es). Comprueba la página correspondiente para confirmar.',
  pt: 'A conta ou as permissões mudaram. O resultado de {count} ação(ões) não foi exibido. Verifique na página correspondente para confirmar.',
}

export function getStaleWriteDiscardedMessage(count: number, fallback?: string | null): string {
  const safeCount = Math.max(1, Math.trunc(count))
  return STALE_WRITE_DISCARDED_MESSAGES[resolveAdminNoticeLocale(fallback)].replace('{count}', String(safeCount))
}
