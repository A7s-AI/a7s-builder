import type { CommerceStatusResponse } from './client.ts'

export type PasswordRouteKind = 'sign-up' | 'forgot-password' | 'reset-password'

export interface PasswordRouteAccess {
  readonly allowed: boolean
  readonly action: 'render' | 'redirect-sign-in' | 'disabled-notice'
}

/**
 * Unified passwordless gating policy for `/sign-up`, `/forgot-password`, and `/reset-password`.
 * - Preserves `setup` and `protected_demo` surfaces so local onboarding never enters a redirect loop.
 * - When `status` is `'ready'` or `'local'` and `canPassword` is not enabled:
 *   - `/sign-up` redirects seamlessly to `/sign-in` (email link / Google auto-provision on first sign-in).
 *   - `/forgot-password` and `/reset-password` render a clear disabled notice with a single Sign-In CTA.
 */
export function resolvePasswordRouteAccess(
  kind: PasswordRouteKind,
  service: Pick<CommerceStatusResponse, 'status' | 'canPassword'> | undefined,
): PasswordRouteAccess {
  if (!service || (service.status !== 'ready' && service.status !== 'local')) {
    return { allowed: true, action: 'render' }
  }
  if (service.canPassword === true) {
    return { allowed: true, action: 'render' }
  }
  if (kind === 'sign-up') {
    return { allowed: false, action: 'redirect-sign-in' }
  }
  return { allowed: false, action: 'disabled-notice' }
}

export function buildSignInRedirectHref(language: string, returnTo: string): string {
  const suffix = returnTo && returnTo !== '/account' ? `&returnTo=${encodeURIComponent(returnTo)}` : ''
  return `/sign-in?lang=${encodeURIComponent(language)}${suffix}`
}
