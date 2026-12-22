import { Buffer } from 'node:buffer'
import { allowedOutputHosts, secureOrigin } from '../config'
import { object, type MediaAsset, type MediaEnv } from '../contracts'
import { ProviderError } from './contracts'

export async function readBytes(response: Response, maximum: number) {
  if (!response.body || Number(response.headers.get('Content-Length')) > maximum) {
    await response.body?.cancel()
    throw new ProviderError('failed', 'invalid_asset')
  }
  const chunks: Uint8Array[] = []
  let size = 0
  const reader = response.body.getReader()
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maximum) {
        await reader.cancel()
        throw new ProviderError('failed', 'invalid_asset')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks, size)
}

export async function readObject(response: Response, maximum = 131072) {
  try {
    return object(JSON.parse((await readBytes(response, maximum)).toString('utf8')))
  } catch {
    return null
  }
}

export function endpoint(origin: string | undefined, fallback: string, path: string) {
  const resolved = secureOrigin(origin ?? fallback)
  if (!resolved) throw new ProviderError('failed', 'provider_configuration')
  return resolved + path
}

function rejectedBeforeGeneration(provider: 'bf16' | 'evolink' | undefined, url: string, error: Record<string, unknown>) {
  if (provider) {
    return Object.keys(error).every(key => ['code', 'type', 'message', 'param'].includes(key)) &&
      (provider === 'evolink' ? error.code === 'rate_limit_exceeded' && error.type === 'rate_limit_error'
        : error.code === 'concurrency_limit_exceeded')
  }
  // Keep the standalone OpenRouter adapter compatible with the original four-argument transport.
  if (url !== 'https://openrouter.ai/api/v1/chat/completions' || error.code !== 429 ||
      typeof error.message !== 'string' || !error.message.trim() ||
      !Object.keys(error).every(key => ['code', 'message', 'metadata'].includes(key))) return false
  if (error.metadata === undefined) return true
  const metadata = object(error.metadata)
  return Boolean(metadata && Object.keys(metadata).every(key =>
    (key === 'error_type' && metadata[key] === 'rate_limit_exceeded') ||
    (key === 'provider_code' && ['rate_limited', 'rate_limit_exceeded', '429'].includes(String(metadata[key]))) ||
    (key === 'provider_name' && typeof metadata[key] === 'string')))
}

export async function wire(
  fetcher: typeof fetch,
  url: string,
  init: RequestInit,
  phase: 'submit' | 'read' | 'asset' | 'render',
  provider?: 'bf16' | 'evolink',
) {
  const ambiguous = phase === 'submit' ? 'unknown' : 'retry'
  let response: Response
  try {
    response = await fetcher(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(phase === 'render' ? 90_000 : 18_000),
    })
  } catch {
    throw new ProviderError(ambiguous, 'upstream_unavailable')
  }
  if (phase === 'asset') {
    if (response.status === 200 && !response.redirected) return response
    await response.body?.cancel()
    if ([403, 404, 410].includes(response.status)) throw new ProviderError('retry', 'result_expired')
    if (response.ok || response.redirected || (response.status >= 300 && response.status < 400)) {
      throw new ProviderError('failed', 'invalid_asset')
    }
    throw new ProviderError('retry', 'upstream_unavailable')
  }
  if (!response.ok) {
    if (response.status === 429 && (phase === 'submit' || phase === 'read')) {
      const retryAfter = response.headers.get('Retry-After') ?? undefined
      if (phase === 'read') {
        await response.body?.cancel()
        throw new ProviderError('retry', 'poll_throttled', retryAfter)
      }
      // An intermediary or a provider interrupting a paid generation can also send 429.
      // Only retry a documented rejection envelope with no contradictory task or usage data.
      const body = await readObject(response)
      const error = object(body?.error)
      const ambiguousHeaders = ['location', 'x-generation-id', 'x-openrouter-generation-id', 'x-task-id', 'x-bf16-cost-usd']
      if (body && Object.keys(body).length === 1 && error && !response.redirected &&
          !ambiguousHeaders.some(name => response.headers.has(name)) &&
          !response.headers.get('content-type')?.toLowerCase().includes('text/event-stream') &&
          rejectedBeforeGeneration(provider, url, error)) {
        throw new ProviderError('retry', 'upstream_busy', retryAfter)
      }
      throw new ProviderError('unknown', 'upstream_unavailable')
    }
    await response.body?.cancel()
    if (phase === 'read') {
      throw new ProviderError('retry', 'upstream_unavailable')
    }
    if (phase === 'render') {
      throw new ProviderError(response.status === 422 ? 'failed' : 'retry', 'composition_failed')
    }
    if ([400, 401, 402, 403, 404, 422].includes(response.status)) {
      throw new ProviderError('failed', 'upstream_rejected')
    }
    throw new ProviderError('unknown', 'upstream_unavailable')
  }
  return response
}

export function resultLink(data: Record<string, unknown>, modality: 'image' | 'video' | 'audio') {
  const field = modality === 'image' ? 'image_url' : modality === 'video' ? 'video_url' : 'audio_url'
  for (const list of [data.results, data.result_data]) {
    if (!Array.isArray(list)) continue
    const first = list[0]
    const value = typeof first === 'string' ? first : object(first)?.url ?? object(first)?.[field]
    if (typeof value === 'string' && value) return value
  }
  return null
}

export function amount(value: unknown) {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value))) return undefined
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 && number < 1e9 ? number : undefined
}

export function providerId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{4,128}$/.test(value)
}

export function validText(value: unknown, maximum: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > maximum) {
    throw new ProviderError('failed', 'invalid_script')
  }
  return value.trim()
}

export function fileFormat(asset: MediaAsset, key?: string) {
  if (asset === 'image' && key?.endsWith('.jpg')) return { name: 'poster.jpg', type: 'image/jpeg' }
  if (asset === 'image') return { name: 'poster.png', type: 'image/png' }
  return null
}

export function imageExtension(bytes: Uint8Array) {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return '.png'
  if (buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) return '.jpg'
  throw new ProviderError('failed', 'invalid_asset')
}

export async function downloadVerifiedAsset(
  env: MediaEnv,
  fetcher: typeof fetch,
  rawUrl: unknown,
  modality: 'image' | 'video' | 'audio',
) {
  let url: URL | null
  try {
    url = typeof rawUrl === 'string' ? new URL(rawUrl) : null
  } catch {
    url = null
  }
  const hosts = allowedOutputHosts(env)
  if (url?.protocol !== 'https:' || url.username || url.password || url.port || url.hash || !hosts?.includes(url.hostname)) {
    throw new ProviderError('failed', 'invalid_asset_host')
  }
  const asset = await wire(fetcher, url.href, { credentials: 'omit' }, 'asset')
  const bytes = await readBytes(asset, modality === 'video' ? 8 * 1024 * 1024 : 5 * 1024 * 1024)
  if (modality === 'image') {
    imageExtension(bytes)
  } else if (modality === 'video') {
    if (bytes.subarray(4, 8).toString() !== 'ftyp') throw new ProviderError('failed', 'invalid_asset')
  } else if (bytes.subarray(0, 3).toString() !== 'ID3' && !(bytes[0] === 255 && (bytes[1] & 224) === 224)) {
    throw new ProviderError('failed', 'invalid_asset')
  }
  return bytes
}
