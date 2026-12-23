/**
 * Compares the configured Commerce APP_ORIGIN against the incoming request origin.
 * In local `test` mode only, `http://127.0.0.1:<port>` and `http://localhost:<port>`
 * are treated as equivalent loopback origins so opening either address in a browser
 * works without false local-setup warnings. Production/live mode stays strict.
 */
export function originsMatchForEnvironment(
  configuredOrigin: string | undefined,
  requestOrigin: string,
  environment: string | null,
): boolean {
  if (!configuredOrigin) return false
  if (configuredOrigin === requestOrigin) return true
  if (environment !== 'test') return false
  try {
    const configured = new URL(configuredOrigin)
    const incoming = new URL(requestOrigin)
    return (
      configured.protocol === 'http:' &&
      incoming.protocol === 'http:' &&
      configured.port === incoming.port &&
      ['127.0.0.1', 'localhost'].includes(configured.hostname) &&
      ['127.0.0.1', 'localhost'].includes(incoming.hostname)
    )
  } catch {
    return false
  }
}
