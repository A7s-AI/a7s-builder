import { CommerceError } from '../db.ts'
import type { MailChannel, MailEnv, MailMessage, MailProvider } from './types.ts'

export function cloudflareMailProvider(
  binding: NonNullable<MailEnv['COMMERCE_EMAIL']>,
): MailProvider {
  return {
    channel: 'cloudflare',
    async send(message: MailMessage) {
      await binding.send(message)
    },
  }
}

export function resendMailProvider(apiKey: string, fetcher: typeof fetch = fetch): MailProvider {
  return {
    channel: 'resend',
    async send(message: MailMessage) {
      const response = await fetcher('https://api.resend.com/emails', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
        headers: {
          Authorization: 'Bearer ' + apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: message.from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          ...(message.html ? { html: message.html } : {}),
        }),
      })
      if (!response.ok) {
        throw new CommerceError('mail_unavailable', 503)
      }
    },
  }
}

function validRelayUrl(raw: string, mode?: string): string {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new CommerceError('mail_provider_misconfigured', 503)
  }
  const localLoopback = mode === 'test' && url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)
  if ((url.protocol !== 'https:' && !localLoopback) || url.username || url.password) {
    throw new CommerceError('mail_provider_misconfigured', 503)
  }
  return url.href
}

export function smtpRelayMailProvider(
  relayUrl: string,
  token?: string,
  mode?: string,
  fetcher: typeof fetch = fetch,
): MailProvider {
  const endpoint = validRelayUrl(relayUrl, mode)
  return {
    channel: 'smtp_relay',
    async send(message: MailMessage) {
      const response = await fetcher(endpoint, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: JSON.stringify({
          from: message.from,
          to: message.to,
          subject: message.subject,
          text: message.text,
          ...(message.html ? { html: message.html } : {}),
        }),
      })
      if (!response.ok) {
        throw new CommerceError('mail_unavailable', 503)
      }
    },
  }
}

export function resolveMailProvider(env: MailEnv, fetcher: typeof fetch = fetch): MailProvider | null {
  const from = env.COMMERCE_EMAIL_FROM?.trim()
  if (!from) return null
  const requested = env.COMMERCE_MAIL_PROVIDER?.trim().toLowerCase() as MailChannel | '' | undefined

  if (requested) {
    if (requested === 'cloudflare') {
      if (!env.COMMERCE_EMAIL) throw new CommerceError('mail_provider_misconfigured', 503)
      return cloudflareMailProvider(env.COMMERCE_EMAIL)
    }
    if (requested === 'resend') {
      const key = env.COMMERCE_RESEND_API_KEY?.trim()
      if (!key) throw new CommerceError('mail_provider_misconfigured', 503)
      return resendMailProvider(key, fetcher)
    }
    if (requested === 'smtp_relay') {
      const url = env.COMMERCE_SMTP_RELAY_URL?.trim()
      if (!url) throw new CommerceError('mail_provider_misconfigured', 503)
      return smtpRelayMailProvider(url, env.COMMERCE_SMTP_RELAY_TOKEN?.trim(), env.COMMERCE_MODE, fetcher)
    }
    throw new CommerceError('mail_provider_misconfigured', 503)
  }

  if (env.COMMERCE_EMAIL) return cloudflareMailProvider(env.COMMERCE_EMAIL)
  if (env.COMMERCE_RESEND_API_KEY?.trim()) return resendMailProvider(env.COMMERCE_RESEND_API_KEY.trim(), fetcher)
  if (env.COMMERCE_SMTP_RELAY_URL?.trim()) {
    return smtpRelayMailProvider(env.COMMERCE_SMTP_RELAY_URL.trim(), env.COMMERCE_SMTP_RELAY_TOKEN?.trim(), env.COMMERCE_MODE, fetcher)
  }
  return null
}

function candidateMailProviders(env: MailEnv, fetcher: typeof fetch): MailProvider[] {
  const from = env.COMMERCE_EMAIL_FROM?.trim()
  if (!from) return []
  const providers: MailProvider[] = []
  const add = (channel: MailChannel, build: () => MailProvider | null) => {
    if (providers.some(existing => existing.channel === channel)) return
    try {
      const built = build()
      if (built && !providers.some(existing => existing.channel === built.channel)) providers.push(built)
    } catch {
      // A misconfigured fallback channel must not block other configured channels.
    }
  }

  try {
    const primary = resolveMailProvider(env, fetcher)
    if (primary) add(primary.channel, () => primary)
  } catch {
    // Fall through to other explicitly configured backup channels.
  }
  add('cloudflare', () => (env.COMMERCE_EMAIL ? cloudflareMailProvider(env.COMMERCE_EMAIL) : null))
  add('resend', () => {
    const key = env.COMMERCE_RESEND_API_KEY?.trim()
    return key ? resendMailProvider(key, fetcher) : null
  })
  add('smtp_relay', () => {
    const url = env.COMMERCE_SMTP_RELAY_URL?.trim()
    return url ? smtpRelayMailProvider(url, env.COMMERCE_SMTP_RELAY_TOKEN?.trim(), env.COMMERCE_MODE, fetcher) : null
  })
  return providers
}

const defaultSleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

/**
 * Delivers a transactional mail with short 200 ms backoff retries on the primary
 * channel, then automatically fails over to other configured backup channels.
 * Never throws; callers decide the anti-enumeration response policy.
 */
export async function sendMailWithFallback(
  env: MailEnv,
  message: MailMessage,
  options: {
    fetcher?: typeof fetch
    maxRetries?: number
    retryDelayMs?: number
    sleep?: (ms: number) => Promise<void>
  } = {},
): Promise<{ delivered: boolean; channel?: MailChannel; attempts: number }> {
  const fetcher = options.fetcher ?? globalThis.fetch
  const providers = candidateMailProviders(env, fetcher)
  if (providers.length === 0) return { delivered: false, attempts: 0 }
  const maxRetries = Math.max(0, Math.min(3, options.maxRetries ?? 2))
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? 200)
  const sleep = options.sleep ?? defaultSleep
  let attempts = 0
  let lastChannel: MailChannel | undefined

  for (let index = 0; index < providers.length; index += 1) {
    const provider = providers[index]!
    lastChannel = provider.channel
    const retriesForChannel = index === 0 ? maxRetries : Math.min(1, maxRetries)
    for (let attempt = 0; attempt <= retriesForChannel; attempt += 1) {
      if (attempt > 0) await sleep(retryDelayMs)
      attempts += 1
      try {
        await provider.send(message)
        return { delivered: true, channel: provider.channel, attempts }
      } catch {
        // Retry the same channel after short backoff, or fail over to the next provider.
      }
    }
  }
  return { delivered: false, channel: lastChannel, attempts }
}

export function mailEnabled(env: MailEnv): boolean {
  try {
    return resolveMailProvider(env) !== null
  } catch {
    return false
  }
}
