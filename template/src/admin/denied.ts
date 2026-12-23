import { getMessages, languageNames, type Locale } from '../i18n.ts'
import type { PublicSiteConfig } from '../kernel/public-config.ts'
import { publicHref } from '../locale-paths'
import { createdAtLeastV170, hasFaviconSvg, siteTheme } from '../studio/site'
import design from '../styles/design-tokens.css?raw'
import presets from '../styles/presets.css?raw'
import { buildThemeBootstrapScript, resolveInitialTheme, type RuntimeThemeOverrides } from '../theme.ts'
import { ADMIN_PRIVATE_HEADERS } from './control-plane/http-adapter.ts'
import layout from './denied.css?raw'
import { ADMIN_LOCALE_COOKIE, readCookieValue } from './ui/boot-locale.ts'

const copy: Record<Locale, [string, string, string]> = {
  en: ['Admin access required', 'Sign in with an administrator account to continue.', 'Back home'],
  zh: ['需要管理员权限', '请使用有管理权限的账户登录后继续。', '返回首页'],
  ja: ['管理者権限が必要です', '管理者アカウントでログインしてください。', 'ホームに戻る'],
  ko: ['관리자 권한이 필요합니다', '계속하려면 관리자 계정으로 로그인하세요.', '홈으로 돌아가기'],
  de: ['Adminrechte erforderlich', 'Melde dich mit einem Administratorkonto an, um fortzufahren.', 'Zur Startseite'],
  fr: ['Accès administrateur requis', 'Connectez-vous avec un compte administrateur pour continuer.', 'Retour à l’accueil'],
  es: ['Se requiere acceso de administrador', 'Inicia sesión con una cuenta de administrador para continuar.', 'Volver al inicio'],
  pt: ['Acesso de administrador necessário', 'Entre com uma conta de administrador para continuar.', 'Voltar ao início'],
}

const localPreviewDescription: Record<Locale, string> = {
  en: 'Admin is closed in local preview. Deploy your site and sign in with the owner email.',
  zh: '本地预览不开放后台，部署后用站长邮箱登录。',
  ja: 'ローカルプレビューでは管理画面を利用できません。デプロイ後にオーナーのメールアドレスでログインしてください。',
  ko: '로컬 미리보기에서는 관리자 페이지가 열리지 않습니다. 배포 후 소유자 이메일로 로그인하세요.',
  de: 'Der Admin-Bereich ist in der lokalen Vorschau deaktiviert. Nach dem Deploy mit der Eigentümer-E-Mail anmelden.',
  fr: 'L’espace d’administration est fermé en aperçu local. Déployez le site puis connectez-vous avec l’e-mail du propriétaire.',
  es: 'El panel de administración no está disponible en la vista previa local. Despliega el sitio e inicia sesión con el correo del propietario.',
  pt: 'O painel de administração fica fechado na prévia local. Faça o deploy e entre com o e-mail do proprietário.',
}

function matchSupportedLocale(raw: string | null | undefined): Locale | null {
  if (!raw) return null
  const primary = raw.trim().toLowerCase().split(/[-_]/)[0] ?? ''
  return Object.hasOwn(languageNames, primary) ? (primary as Locale) : null
}

function resolveDeniedLocale(request: Request, defaultLocale?: string | null): Locale {
  const url = new URL(request.url)
  const fromQuery = matchSupportedLocale(url.searchParams.get('lang'))
  if (fromQuery) return fromQuery
  const fromCookie = matchSupportedLocale(readCookieValue(request.headers.get('cookie'), ADMIN_LOCALE_COOKIE))
  if (fromCookie) return fromCookie
  const accept = request.headers.get('accept-language')
  if (accept) {
    for (const part of accept.split(',')) {
      const matched = matchSupportedLocale(part.split(';')[0])
      if (matched) return matched
    }
  }
  return matchSupportedLocale(defaultLocale) ?? 'en'
}

// Keep the generated selectors and media queries for local theme previews.
// Only inline the declarations this standalone page uses under its nonce.
const styles = (presets
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*--(?!(?:background|foreground|muted-foreground|primary|primary-foreground|primary-hover|ring|radius-button|button-primary-shadow|heading-weight|heading-tracking|font-sans-stack|font-display-stack):)[\w-]+:.*$/gm, '')
  + design + layout).replaceAll('<', '\\3c ')

function escapeHtml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

export function adminDenied(
  request: Request,
  site: Pick<PublicSiteConfig, 'brandName' | 'defaultLocale'> & { readonly brandLogoUrl?: string | null },
  overrides: RuntimeThemeOverrides,
  signInHref?: (path: string, lang: string) => string,
  options?: { readonly localPreview?: boolean },
) {
  const url = new URL(request.url)
  const lang = resolveDeniedLocale(request, site.defaultLocale)
  const [title, defaultDescription, home] = copy[lang]
  const isLocalPreview = options?.localPreview === true
  const description = isLocalPreview ? localPreviewDescription[lang] : defaultDescription
  const brand = escapeHtml(site.brandName)
  const rawLogo = typeof site.brandLogoUrl === 'string' && site.brandLogoUrl.trim() ? site.brandLogoUrl.trim() : null
  const logoHref = rawLogo ?? (hasFaviconSvg && createdAtLeastV170 ? '/favicon.svg' : null)
  const safeLogoHref = logoHref ? escapeHtml(logoHref) : null
  const logoKind = rawLogo ? 'custom' : 'favicon'
  const imgSrcDirective = logoHref
    ? ` img-src ${rawLogo && /^https:/i.test(rawLogo) ? "'self' https:" : "'self'"};`
    : ''
  const iconType = logoHref?.toLowerCase().endsWith('.svg') ? ' type="image/svg+xml"' : ''
  const iconLink = safeLogoHref ? `\n<link rel="icon"${iconType} href="${safeLogoHref}">` : ''
  const brandGraphic = safeLogoHref
    ? `<img class="brand-logo" data-brand-logo="${logoKind}" src="${safeLogoHref}" alt="" width="28" height="28">`
    : `<span aria-hidden="true">${escapeHtml(Array.from(site.brandName)[0]?.toUpperCase() ?? '')}</span>`
  const login = isLocalPreview ? undefined : signInHref?.(url.pathname + url.search, lang)
  const theme = resolveInitialTheme(siteTheme, false, overrides)
  const bootstrap = buildThemeBootstrapScript(theme.preset, theme.mode, false)
  const nonce = crypto.randomUUID()
  const html = `<!doctype html>
<html lang="${lang}" data-preset="${theme.preset}" data-theme="${theme.defaultPolarity}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${iconLink}
<title>${title} · ${brand}</title>
<script nonce="${nonce}">${bootstrap}</script>
<style nonce="${nonce}">${styles}</style></head>
<body><main>
  <div class="brand">${brandGraphic}${brand}</div>
  <h1>${title}</h1>
  <p>${description}</p>
  ${login ? `<a class="action" href="${escapeHtml(login)}">${getMessages(lang).login}</a>` : ''}
  <a href="${publicHref('/', lang)}">${home}</a>
</main></body></html>`
  return new Response(request.method === 'HEAD' ? null : html, { status: 403, headers: {
    ...ADMIN_PRIVATE_HEADERS, 'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': `default-src 'none';${imgSrcDirective} connect-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`,
  } })
}
