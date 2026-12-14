import { readFileSync } from 'node:fs'
import { join } from 'node:path'

globalThis.fetch = async input => {
  const url = new URL(input)
  const state = JSON.parse(readFileSync(process.env.STARTER_FAKE_STATE))
  if (url.origin !== state.origin) throw new Error('Fixture forbids external transport')
  const starter = JSON.parse(readFileSync(join(state.project, 'starter.json')))
  if (url.pathname === '/api/version') {
    return Response.json({ starter: starter.version, build: starter.source, worker: state.version, tag: state.tag })
  }
  if (url.pathname === '/api/config') {
    return Response.json({ mode: 'demo', protected: false,
      ...(state.owner ? { media: { ownerFirstRun: true, accountReady: true, units: { 'launch-assistant': 1 }, external: false } } : {}) })
  }
  if (url.pathname === '/api/media/tasks' && state.owner) return new Response(null, { status: 401 })
  throw new Error('Unexpected fixture readback')
}
