import { getMessages, languageNames, type Locale } from '../i18n.ts'
import type { PublicSiteConfig } from '../kernel/public-config.ts'
import { publicHref } from '../locale-paths'
import { siteTheme } from '../studio/site'
import design from '../styles/design-tokens.css?raw'
import presets from '../styles/presets.css?raw'
import { buildThemeBootstrapScript, resolveInitialTheme, type RuntimeThemeOverrides } from '../theme.ts'
import { ADMIN_PRIVATE_HEADERS } from './control-plane/http-adapter.ts'
import layout from './denied.css?raw'
import { resolveAdminBootLocale } from './ui/boot-locale.ts'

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
  site: Pick<PublicSiteConfig, 'brandName' | 'defaultLocale'>,
  overrides: RuntimeThemeOverrides,
  signInHref?: (path: string, lang: string) => string,
) {
  const url = new URL(request.url)
  const requested = url.searchParams.get('lang')?.toLowerCase().split('-')[0] ?? ''
  const lang = Object.hasOwn(languageNames, requested) ? requested as Locale : resolveAdminBootLocale({
    cookieHeader: request.headers.get('cookie'),
    defaultLocale: site.defaultLocale,
    acceptLanguage: request.headers.get('accept-language'),
  })
  const [title, description, home] = copy[lang]
  const brand = escapeHtml(site.brandName)
  const login = signInHref?.(url.pathname + url.search, lang)
  const theme = resolveInitialTheme(siteTheme, false, overrides)
  const bootstrap = buildThemeBootstrapScript(theme.preset, theme.mode, false)
  const nonce = crypto.randomUUID()
  const html = `<!doctype html>
<html lang="${lang}" data-preset="${theme.preset}" data-theme="${theme.defaultPolarity}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · ${brand}</title>
<script nonce="${nonce}">${bootstrap}</script>
<style nonce="${nonce}">${styles}</style></head>
<body><main>
  <div class="brand"><span aria-hidden="true">${escapeHtml(Array.from(site.brandName)[0]?.toUpperCase() ?? '')}</span>${brand}</div>
  <h1>${title}</h1>
  <p>${description}</p>
  ${login ? `<a class="action" href="${escapeHtml(login)}">${getMessages(lang).login}</a>` : ''}
  <a href="${publicHref('/', lang)}">${home}</a>
</main></body></html>`
  return new Response(request.method === 'HEAD' ? null : html, { status: 403, headers: {
    ...ADMIN_PRIVATE_HEADERS, 'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': `default-src 'none'; connect-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`,
  } })
}
