import { request } from '@playwright/test'

export function fixtureOrigin() {
  const port = Number(process.env.STUDIO_FIXTURE_PORT)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('The Starter E2E server did not report a valid loopback port.')
  }
  return `http://127.0.0.1:${port}`
}

export default async function waitForFixture() {
  const origin = fixtureOrigin()
  const code = process.env.STUDIO_TEST_CODE
  if (!code) throw new Error('The Starter E2E access code was not initialized.')

  // Use a fresh cookie jar on the advertised loopback server. Never follow a
  // redirect with the fixture code or wait for a site-owned page to fetch config.
  const client = await request.newContext({ baseURL: origin, maxRedirects: 0, timeout: 90_000 })
  async function checkConfig(signedIn: boolean) {
    const response = await client.get('/api/config')
    if (!response.ok()) throw new Error(`Fixture config returned HTTP ${response.status()}.`)
    const config = await response.json()
    if (config.mode !== 'demo' || config.access !== 'code' || config.protected !== true ||
      config.signedIn !== signedIn || config.canAdmin || config.media?.requested) {
      throw new Error(signedIn ? 'Fixture login did not establish a signed demo session.'
        : 'Fixture did not start in signed-out protected demo mode.')
    }
  }
  try {
    await checkConfig(false)
    const login = await client.post('/api/session', { headers: { Origin: origin }, data: { code } })
    if (!login.ok()) throw new Error(`Fixture login returned HTTP ${login.status()}.`)
    await checkConfig(true)
    console.log(`Starter E2E ready on ${origin}`)
  } finally {
    await client.dispose()
  }
}
