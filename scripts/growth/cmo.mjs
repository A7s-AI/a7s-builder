import { eventName, exportEvent, publicDomain, sampleEvent } from './site.mjs'

const day = 86_400_000
const cacheWindowSeconds = 30
const completionMarker = 'real_completion_v1'
const eventTypes = {
  prebuilt_sample: {
    metric: 'human prebuilt sample occurrences per human landing pageview',
    proposal: 'Inspect how visitors find the sample preview. Test a clearer sample label or placement.',
  },
  asset_delivery: {
    metric: 'human asset delivery occurrences per human landing pageview',
    proposal: 'Inspect the path from a ready result to a complete download. Test clearer export controls or feedback.',
  },
  real_completion: {
    metric: 'human confirmed live completion occurrences per human landing pageview',
    proposal: 'Inspect the verified live generation path. Test a reversible change where users encounter friction before a real result is ready.',
  },
}
const count = value => Number.isSafeInteger(value) && value >= 0
const time = value => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) throw new Error('Use YYYY-MM-DD dates in the site time zone.')
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed) || iso(parsed) !== value) throw new Error('Use a valid calendar date.')
  return parsed
}
const iso = value => new Date(value).toISOString().slice(0, 10)

function measurement(name, config, requireMeaning) {
  const event = eventName(name)
  const knownMeaning = event === sampleEvent ? 'prebuilt_sample' : event === exportEvent ? 'asset_delivery' : undefined
  const eventMeaning = config.eventMeaning ?? knownMeaning ?? (requireMeaning ? undefined : 'unclassified')
  if ((knownMeaning && eventMeaning !== knownMeaning) ||
      (!Object.hasOwn(eventTypes, eventMeaning) && (requireMeaning || eventMeaning !== 'unclassified'))) {
    throw new Error('Choose the event’s actual purpose: prebuilt_sample for demo_sample_ready, asset_delivery for asset_download_success, or an independent verified event for real_completion.')
  }
  const filters = [['filter', 'event:is:' + event]]
  if (eventMeaning !== 'real_completion') return { eventMeaning, filters }
  const provenance = config.realCompletion
  if (provenance?.ownerVerified !== true || !provenance.verifiedFrom) {
    throw new Error('Verify a dedicated live success handler with the owner and set realCompletion.ownerVerified and realCompletion.verifiedFrom.')
  }
  time(provenance.verifiedFrom)
  // The public API filters property keys. This independently instrumented marker
  // is present only for live success. Exclude rows carrying any legacy mode tag.
  filters.push(['filter', 'prop_key:is:' + completionMarker], ['filter', 'prop_key:is_not:mode'])
  return { eventMeaning, filters, verifiedFrom: provenance.verifiedFrom }
}

function unverifiedPeriod(dates, event) {
  return event.verifiedFrom && time(dates.from) < time(event.verifiedFrom)
}

export class StatsError extends Error {
  constructor(status, retryAfter) {
    super(status)
    this.status = status
    this.retryAfter = retryAfter
  }
}

async function request(path, params, apiKey, fetcher) {
  const url = new URL(path, 'https://a7s.ai')
  url.search = new URLSearchParams(params).toString()
  let response
  try {
    response = await fetcher(url, {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + apiKey, Accept: 'application/json' },
      signal: AbortSignal.timeout(20_000), redirect: 'error',
    })
  } catch { throw new StatsError('network_unavailable') }
  if (!response.ok) {
    if (response.status === 401) throw new StatsError('invalid_or_expired_credential')
    if ([403, 404].includes(response.status)) throw new StatsError('site_missing_or_permission_insufficient')
    if (response.status === 429) {
      const retry = response.headers.get('Retry-After')
      throw new StatsError('rate_or_quota_limited', /^\d{1,9}$/.test(retry ?? '') ? Number(retry) : undefined)
    }
    if (response.status === 400) {
      const kind = params.some(([name, value]) => name === 'filter' && value.startsWith('prop_key:'))
      throw new StatsError(kind ? 'real_completion_query_refused_check_provenance_and_raw_retention' : 'query_refused_check_dates_and_raw_retention')
    }
    if (response.status === 504) throw new StatsError('query_timeout')
    throw new StatsError('stats_unavailable')
  }
  try {
    const body = await response.json()
    if (body === null || typeof body !== 'object') throw new Error('Invalid response')
    return body
  }
  catch { throw new StatsError('unexpected_response') }
}

function range(from, to, today) {
  const size = (time(to) - time(from)) / day + 1
  if (size < 1 || size > 31 || time(to) >= time(today)) {
    throw new Error('Use 1 to 31 complete days in the site time zone.')
  }
  return { from, to, size }
}

async function matchSite(config, apiKey, fetcher) {
  const domain = publicDomain(config.domain)
  const id = config.siteId
  if (typeof id !== 'string' || !id || /[^A-Za-z0-9._~-]/.test(id) || id === '.' || id === '..') {
    throw new StatsError('invalid_site_id')
  }
  const { data } = await request('/api/sites', [], apiKey, fetcher)
  if (!Array.isArray(data)) throw new StatsError('unexpected_response')
  const matchesDomain = item => typeof item?.domain === 'string' && item.domain.toLowerCase() === domain
  const candidates = data.filter(item => item?.id === id || matchesDomain(item))
  const [site] = candidates
  if (candidates.length !== 1 || site.id !== id || !matchesDomain(site)) {
    throw new StatsError('site_missing_or_permission_insufficient')
  }
  if (typeof site.timezone !== 'string' || !site.timezone) throw new StatsError('unexpected_response')
  return site
}

function statsPath(site, report) {
  return '/api/sites/' + encodeURIComponent(site.id) + '/stats/' + report
}

function checkStatsScope(meta, site, dates) {
  if (meta?.siteId !== site.id || meta.timezone !== site.timezone ||
      meta.range?.from !== dates.from || meta.range.to !== dates.to) {
    throw new StatsError('unexpected_response')
  }
  if (meta.dailyOnly || meta.source !== 'events') throw new StatsError('raw_events_unavailable')
}

async function series(site, dates, args, apiKey, fetcher) {
  const { data, meta } = await request(statsPath(site, 'timeseries'),
    [['from', dates.from], ['to', dates.to], ['interval', 'day'], ...args], apiKey, fetcher)
  checkStatsScope(meta, site, dates)
  if (!Array.isArray(data) || !data.every(point => count(point?.human) && count(point?.ai))) {
    throw new StatsError('unexpected_response')
  }
  return {
    human: data.reduce((sum, point) => sum + point.human, 0),
    ai: data.reduce((sum, point) => sum + point.ai, 0),
  }
}

async function snapshot(site, dates, config, event, apiKey, fetcher) {
  const landing = config.landing ?? '/'
  if (!/^\/[a-z0-9/_-]*$/i.test(landing) || landing.startsWith('//')) throw new Error('Use an exact landing path.')
  const pageviews = await series(site, dates, [['metric', 'pageviews'], ['filter', 'page:is:' + landing]], apiKey, fetcher)
  const events = await series(site, dates, [['metric', 'events'], ...event.filters], apiKey, fetcher)
  return { from: dates.from, to: dates.to, eventMeaning: event.eventMeaning,
    humanLandingPageviews: pageviews.human, humanEventOccurrences: events.human, aiEventOccurrences: events.ai }
}

function rate(summary) {
  return summary.humanEventOccurrences / summary.humanLandingPageviews
}

export async function runCmo(config, apiKey, fetcher = fetch, now = new Date()) {
  if (config.read !== 'authorized') return { status: 'skipped_without_read_authorization' }
  if (!apiKey?.startsWith('a7s_') || apiKey.startsWith('a7s_sk_') || apiKey.startsWith('a7s_share_')) return { status: 'read_credential_required' }
  const event = measurement(config.activation, config, true)
  const type = eventTypes[event.eventMeaning]
  const minimum = config.minimumLandingViews
  const goal = config.targetEventsPerLandingView
  if (!count(minimum) || minimum < 1 || !Number.isFinite(goal) || goal <= 0) {
    throw new Error('Set a minimum sample and a positive event-per-view goal.')
  }
  if (unverifiedPeriod(config, event)) return { status: 'real_completion_provenance_unverified', eventMeaning: event.eventMeaning }
  try {
    const site = await matchSite(config, apiKey, fetcher)
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: site.timezone, dateStyle: 'short' }).format(now)
    const dates = range(config.from, config.to, today)
    let releaseReview = { status: 'no_owner_recorded_release' }
    if (config.lastRelease) {
      const released = time(config.lastRelease.date)
      const length = config.lastRelease.days ?? 7
      if (config.lastRelease.ownerConfirmed !== true || !count(length) || length < 1 || length > 31 ||
          !/^[0-9a-f]{7,64}$/i.test(config.lastRelease.revision ?? '')) throw new Error('Record the owner-confirmed live revision and comparison window.')
      const end = iso(released + day * length)
      if (time(end) >= time(today)) releaseReview = { status: 'waiting_for_complete_post_release_window' }
      else {
        if (time(dates.from) <= released) throw new Error('Choose a proposal window after the last published change.')
        const beforeDates = range(iso(released - day * length), iso(released - day), today)
        if (unverifiedPeriod(beforeDates, event)) releaseReview = { status: 'real_completion_provenance_unverified' }
        else {
          const before = await snapshot(site, beforeDates, config, event, apiKey, fetcher)
          const after = await snapshot(site, range(iso(released + day), end, today), config, event, apiKey, fetcher)
          releaseReview = Math.min(before.humanLandingPageviews, after.humanLandingPageviews) < minimum
            ? { status: 'insufficient_sample', before, after }
            : { status: 'observed_change', deltaEventsPerView: rate(after) - rate(before), before, after }
        }
      }
    }
    if (!['observed_change', 'no_owner_recorded_release'].includes(releaseReview.status)) {
      return { status: 'awaiting_release_evidence', eventMeaning: event.eventMeaning, releaseReview }
    }
    const current = await snapshot(site, dates, config, event, apiKey, fetcher)
    const result = {
      source: 'a7s_stats_api', releaseReview, current, eventMeaning: event.eventMeaning,
      metric: type.metric, cacheWindowSeconds,
    }
    if (current.humanLandingPageviews < minimum) return { ...result, status: 'insufficient_sample' }
    if (current.humanEventOccurrences === 0 && config.eventVerified !== true) {
      return { ...result, status: 'no_human_event_evidence' }
    }
    if (rate(current) >= goal) return { ...result, status: 'goal_met', eventsPerView: rate(current) }
    return {
      ...result, status: 'opportunity', eventsPerView: rate(current), goal,
      proposal: type.proposal,
    }
  } catch (error) {
    if (error instanceof StatsError) return { status: error.status, retryAfterSeconds: error.retryAfter }
    throw error
  }
}

export async function readEvent(config, apiKey, fetcher = fetch) {
  if (config.read !== 'authorized') return { status: 'skipped_without_read_authorization' }
  if (!apiKey?.startsWith('a7s_') || apiKey.startsWith('a7s_sk_') || apiKey.startsWith('a7s_share_')) return { status: 'read_credential_required' }
  const event = measurement(config.event, config, false)
  const from = time(config.from)
  const to = time(config.to)
  if (to < from || to - from > 30 * day) throw new Error('Use a readback window of 1 to 31 days.')
  if (unverifiedPeriod(config, event)) return { status: 'real_completion_provenance_unverified', eventMeaning: event.eventMeaning }
  try {
    const site = await matchSite(config, apiKey, fetcher)
    const args = event.filters
    const events = await series(site, config, [['metric', 'events'], ...args], apiKey, fetcher)
    const { data, meta } = await request(statsPath(site, 'ai-readers'),
      [['from', config.from], ['to', config.to], ...args], apiKey, fetcher)
    checkStatsScope(meta, site, config)
    if (!Array.isArray(data) || !data.every(row => typeof row?.class === 'string' && count(row.visits))) {
      throw new StatsError('unexpected_response')
    }
    return {
      status: 'read', source: 'a7s_stats_api', from: config.from, to: config.to,
      eventMeaning: event.eventMeaning, cacheWindowSeconds,
      humanEventOccurrences: events.human, aiEventOccurrences: events.ai,
      otherBotVisits: data.filter(row => row.class === 'bot').reduce((sum, row) => sum + row.visits, 0),
      installStatus: 'unverified_by_this_query',
    }
  } catch (error) {
    if (error instanceof StatsError) return { status: error.status, retryAfterSeconds: error.retryAfter }
    throw error
  }
}
