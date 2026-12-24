/**
 * Single source of truth for support email validation and sanitization across
 * Admin settings persistence, runtime public-config fallback, and UI forms.
 * Zero external dependencies so both Cloudflare Workers and Node scripts can import it.
 */

export const PLACEHOLDER_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  'your-domain.com',
  'example.com',
  'example.org',
  'example.net',
])

export type SupportEmailErrorCode =
  | 'empty'
  | 'multiline'
  | 'too_long'
  | 'brackets'
  | 'invalid_format'
  | 'placeholder_domain'

export type SupportEmailValidationResult =
  | { readonly ok: true; readonly email: string }
  | {
      readonly ok: false
      readonly code: SupportEmailErrorCode
      readonly message: string
      readonly messageZh: string
    }

const EMAIL_FORMAT_RE = /^[^@\s<>"']+@([^@\s<>"']+\.[^@\s<>"']+)$/
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/

export function validateSupportEmail(
  raw: unknown,
  options: { readonly rejectPlaceholderDomain?: boolean; readonly allowEdgeWhitespace?: boolean } = {},
): SupportEmailValidationResult {
  const rejectPlaceholderDomain = options.rejectPlaceholderDomain ?? true
  const allowEdgeWhitespace = options.allowEdgeWhitespace ?? false

  if (typeof raw !== 'string') {
    return {
      ok: false,
      code: 'empty',
      message: 'SUPPORT_EMAIL must be a valid email address.',
      messageZh: '客服邮箱必须为有效的邮箱地址。',
    }
  }

  if (!allowEdgeWhitespace && CONTROL_CHAR_RE.test(raw)) {
    return {
      ok: false,
      code: 'multiline',
      message: 'SUPPORT_EMAIL must not contain line breaks or control characters.',
      messageZh: '客服邮箱不能包含换行或控制字符。',
    }
  }

  const trimmed = raw.trim()
  if (!trimmed) {
    return {
      ok: false,
      code: 'empty',
      message: 'SUPPORT_EMAIL cannot be blank whitespace. Leave the field completely empty to inherit the environment value.',
      messageZh: '客服邮箱不能只填空格；如需恢复环境变量默认值，请完全清空输入框。',
    }
  }

  if (CONTROL_CHAR_RE.test(trimmed)) {
    return {
      ok: false,
      code: 'multiline',
      message: 'SUPPORT_EMAIL must not contain line breaks or control characters.',
      messageZh: '客服邮箱不能包含换行或控制字符。',
    }
  }

  if (trimmed.length > 254) {
    return {
      ok: false,
      code: 'too_long',
      message: 'SUPPORT_EMAIL exceeds the maximum length of 254 characters.',
      messageZh: '客服邮箱长度不能超过 254 个字符。',
    }
  }

  if (trimmed.includes('[') || trimmed.includes(']')) {
    return {
      ok: false,
      code: 'brackets',
      message: 'SUPPORT_EMAIL still contains bracket placeholders (for example [support@your-domain.com]).',
      messageZh: '客服邮箱不能包含方括号占位符（如 [support@your-domain.com]）。',
    }
  }

  const match = EMAIL_FORMAT_RE.exec(trimmed)
  if (!match) {
    return {
      ok: false,
      code: 'invalid_format',
      message: 'SUPPORT_EMAIL must be a valid email address (for example support@yourbrand.com).',
      messageZh: '请输入有效的客服邮箱格式（例如 support@yourbrand.com）。',
    }
  }

  const [localPart = '', domainRaw = ''] = trimmed.split('@')
  const domain = domainRaw.toLowerCase()
  if (
    !localPart ||
    localPart.startsWith('.') ||
    localPart.endsWith('.') ||
    localPart.includes('..') ||
    domain.startsWith('.') ||
    domain.endsWith('.') ||
    domain.includes('..')
  ) {
    return {
      ok: false,
      code: 'invalid_format',
      message: 'SUPPORT_EMAIL must be a valid email address (for example support@yourbrand.com).',
      messageZh: '请输入有效的客服邮箱格式（例如 support@yourbrand.com）。',
    }
  }

  if (rejectPlaceholderDomain && PLACEHOLDER_EMAIL_DOMAINS.has(domain)) {
    return {
      ok: false,
      code: 'placeholder_domain',
      message: `SUPPORT_EMAIL cannot use placeholder domain "${domain}". Enter your real support email.`,
      messageZh: `客服邮箱不能使用示例域名“${domain}”，请填写真实的客服邮箱。`,
    }
  }

  return { ok: true, email: trimmed }
}

/**
 * Read-side sanitizer for hydrated/env/DB support email values.
 * Separates legacy read compatibility from strict write-time save validation:
 * - Trims edge whitespace/newlines and preserves pre-existing addresses that v1.7.0
 *   already displayed (such as `a..b@domain.tld`).
 * - Judges the address without trailing dots and returns it unchanged: v1.7.1 showed `help@domain.tld.`,
 *   and an upgraded site must not lose its contact.
 * - Still rejects blank strings, internal control/newline characters, bracket placeholders,
 *   oversized strings, and non-email text so corrupted D1 rows never mask a valid env fallback.
 */
export function sanitizeValidSupportEmail(
  raw: unknown,
  options: { readonly rejectPlaceholderDomain?: boolean } = {},
): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 254) return null
  if (CONTROL_CHAR_RE.test(trimmed)) return null
  if (trimmed.includes('[') || trimmed.includes(']')) return null
  const match = EMAIL_FORMAT_RE.exec(trimmed.replace(/\.+$/, ''))
  if (!match) return null
  const domain = (match[1] ?? '').toLowerCase()
  if (!domain || domain.startsWith('.')) return null
  if (options.rejectPlaceholderDomain && PLACEHOLDER_EMAIL_DOMAINS.has(domain)) return null
  return trimmed
}
