// Progressive enhancement for A7s Builder. All core content renders statically without JS.
const $ = (selector, root = document) => root.querySelector(selector)
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector))

const dataNode = $('#a7s-page-data')
const PAGE = dataNode ? JSON.parse(dataNode.textContent) : null

function track(name, props) {
  try {
    window.a7s?.(name, props)
  } catch {}
}

function initLinkTracking() {
  document.addEventListener('click', (event) => {
    const link = event.target?.closest?.('a[href]')
    if (!link) return
    const href = link.getAttribute('href') || ''
    if (link.matches('header .start-link, header .gh-link')) {
      track('click_github_repo', { placement: 'header' })
      return
    }
    if (link.closest('footer') && href === 'https://github.com/A7s-AI/a7s-builder') {
      track('click_github_repo', { placement: 'footer' })
      return
    }
    if (link.classList.contains('doc-url')) {
      const placement = link.closest('#heroPrompt') ? 'hero' : link.closest('#command') ? 'closing' : ''
      if (placement) track('open_start_md', { placement })
      return
    }
    if (link.closest('footer') && href === '/start.md') {
      track('open_start_md', { placement: 'footer' })
      return
    }
    if (/^https:\/\/a7s\.ai\/(?:zh\/)?(?:\?|#|$)/.test(href)) {
      const placement = link.closest('.a7s-hero')
        ? 'hero'
        : link.closest('footer')
          ? 'footer'
          : 'body'
      track('click_a7s_analytics', { placement })
    }
  })
}

function initStickyHeader() {
  const bar = $('.nav-bar')
  if (bar) {
    const sync = () => bar.classList.toggle('scrolled', window.scrollY > 12)
    window.addEventListener('scroll', sync, { passive: true })
    sync()
    return
  }

  const header = $('.a7s-masthead')
  if (!header) return
  const sections = $$('.a7s-nav-links a').filter(link => link.hash).map(link => ({ link, target: $(link.hash) }))
  const end = $('#start')
  let height, current, frame
  function update() {
    frame = 0
    header.classList.toggle('scrolled', window.scrollY >= window.innerHeight)
    const line = height + 32
    const next = end.getBoundingClientRect().top > line
      ? sections.findLast(({ target }) => target.getBoundingClientRect().top <= line)?.link
      : null
    if (current === next) return
    current?.removeAttribute('aria-current')
    next?.setAttribute('aria-current', 'location')
    current = next
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(update)
  }
  function measure() {
    height = Math.ceil(header.getBoundingClientRect().height)
    document.body.style.setProperty('--a7s-header-height', height + 'px')
    schedule()
  }
  measure()
  new ResizeObserver(measure).observe(header)
  new ResizeObserver(schedule).observe(document.body)
  window.addEventListener('scroll', schedule, { passive: true })
  window.addEventListener('resize', schedule)
  // A partially visible control can receive keyboard focus behind the sticky header.
  document.addEventListener('focusin', ({ target }) => {
    if (!target.matches('main :focus-visible, footer :focus-visible') || target.closest('dialog')) return
    const top = target.getBoundingClientRect().top
    if (top >= 0 && top < height) target.scrollIntoView({ block: 'start' })
  })
}

function activeSectionHash() {
  const target = document.getElementById(location.hash.slice(1))
  if (target && target.getBoundingClientRect().bottom > 0 && target.getBoundingClientRect().top < window.innerHeight) return location.hash
  if (window.scrollY < 160) return ''
  const ids = [
    'sample',
    'ledger',
    'numbers',
    'raphael',
    'architecture',
    'source',
    'comparison',
    'menu',
    'faq',
    'start',
  ]
  let current = ''
  for (const id of ids) {
    const el = document.getElementById(id)
    if (el && el.getBoundingClientRect().top <= 150) current = '#' + id
  }
  return current
}

function openAnchorDetails(target) {
  if (!target) return
  if (target.matches('details')) target.open = true
  let ancestor = target.parentElement
  while (ancestor) {
    if (ancestor.matches('details')) ancestor.open = true
    ancestor = ancestor.parentElement
  }
  const fold = target.querySelector(':scope > details.a7s-fold')
  if (fold) fold.open = true
}

function initMenus() {
  const navInner = $('.nav-inner')
  const menuBtn = $('.menu-btn')
  const langDetails = $('#languages')
  const langSummary = langDetails ? $('summary', langDetails) : null
  const langLinks = langDetails ? $$('.lang-menu a', langDetails) : []

  const closeMobile = () => {
    if (!navInner || !menuBtn) return
    navInner.classList.remove('open')
    menuBtn.setAttribute('aria-expanded', 'false')
  }

  const syncLangHashes = () => {
    const hash = activeSectionHash()
    for (const link of langLinks) {
      const base = link.getAttribute('href').split('#')[0]
      link.setAttribute('href', base + hash)
    }
  }

  const setLangCookie = (lang) => {
    if (!lang || !/^[a-z]{2}$/.test(lang)) return
    const secure = location.protocol === 'https:' ? '; Secure' : ''
    document.cookie = `a7s_builder_lang=${lang}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`
  }

  if (langDetails) {
    langDetails.addEventListener('toggle', () => {
      if (langDetails.open) syncLangHashes()
    })
    for (const link of langLinks) {
      link.addEventListener('click', () => {
        setLangCookie(link.dataset.lang)
        if (link.dataset.lang) track('switch_locale', { locale: link.dataset.lang })
        syncLangHashes()
      })
    }
    langDetails.addEventListener('keydown', (event) => {
      if (!langDetails.open) return
      const idx = langLinks.indexOf(document.activeElement)
      if (event.key === 'Escape') {
        langDetails.open = false
        langSummary?.focus()
        event.preventDefault()
      } else if (event.key === 'ArrowDown') {
        event.preventDefault()
        langLinks[(idx + 1 + langLinks.length) % langLinks.length]?.focus()
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        langLinks[(idx - 1 + langLinks.length) % langLinks.length]?.focus()
      } else if (event.key === 'Home') {
        event.preventDefault()
        langLinks[0]?.focus()
      } else if (event.key === 'End') {
        event.preventDefault()
        langLinks[langLinks.length - 1]?.focus()
      }
    })
  }

  window.addEventListener('hashchange', syncLangHashes)

  document.addEventListener('click', (event) => {
    if (menuBtn && event.target.closest('.menu-btn')) {
      const open = navInner.classList.toggle('open')
      menuBtn.setAttribute('aria-expanded', String(open))
      if (langDetails) langDetails.open = false
      return
    }
    if (!event.target.closest('.site-nav')) closeMobile()
    if (langDetails && !event.target.closest('#languages')) langDetails.open = false

    const anchorLink = event.target.closest('a[href^="#"]')
    if (anchorLink && anchorLink.hash && anchorLink.hash.length > 1) {
      openAnchorDetails(document.getElementById(anchorLink.hash.slice(1)))
    }
  })

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return
    closeMobile()
    if (langDetails?.open) {
      langDetails.open = false
      langSummary?.focus()
    }
  })
}

async function copyTextWithFallback(text, manualEl, primaryEl) {
  let ok = false
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text)
      ok = true
    } catch {
      ok = false
    }
  }
  if (!ok) {
    const target = manualEl || primaryEl
    if (manualEl) {
      manualEl.textContent = text
      manualEl.hidden = false
    }
    try {
      const range = document.createRange()
      range.selectNodeContents(target)
      const selection = window.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      ok = document.execCommand('copy')
      if (ok) {
        selection.removeAllRanges()
        if (manualEl) manualEl.hidden = true
      } else {
        target.focus()
      }
    } catch {
      if (manualEl) {
        manualEl.textContent = text
        manualEl.hidden = false
        manualEl.focus()
      }
    }
  }
  return ok
}

function bindGroup(key, update) {
  const buttons = $$(`[data-opt="${key}"] button`)
  function select(index) {
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(index === i)))
    update(index)
  }
  buttons.forEach((button, i) => button.addEventListener('click', () => select(i)))
  return select
}

function initTheme() {
  const button = $('#themeBtn')
  const media = matchMedia('(prefers-color-scheme: dark)')
  let choice
  try {
    choice = sessionStorage.getItem('builder-theme')
  } catch {}
  function render() {
    const dark = choice ? choice === 'dark' : media.matches
    // Apply both palettes in one style calculation, then restore normal hover effects.
    document.body.classList.add('a7s-changing-theme')
    document.body.dataset.theme = dark ? 'dark' : 'light'
    void document.body.offsetWidth
    document.body.classList.remove('a7s-changing-theme')
    $('span', button).textContent = dark ? PAGE.controls.light : PAGE.controls.dark
    button.setAttribute('aria-label', dark ? PAGE.controls.lightAria : PAGE.controls.darkAria)
  }
  button.addEventListener('click', () => {
    choice = document.body.dataset.theme === 'dark' ? 'light' : 'dark'
    try {
      sessionStorage.setItem('builder-theme', choice)
    } catch {}
    render()
  })
  media.addEventListener('change', render)
  render()
}

function initChecks() {
  const panel = $('.a7s-checks')
  const button = $('button', panel)
  const manual = $('pre', panel)
  const feedback = $('[role=status]', panel)
  const text = $$('code', panel).map(code => code.textContent).join('\n')
  const label = button.textContent
  let timer
  button.hidden = false
  button.addEventListener('click', async () => {
    clearTimeout(timer)
    manual.hidden = true
    const ok = await copyTextWithFallback(text, manual)
    feedback.textContent = ok ? PAGE.copy.copiedBtn : PAGE.controls.manual
    feedback.classList.toggle('sr', ok)
    button.textContent = ok ? PAGE.copy.copiedBtn : label
    if (ok) timer = setTimeout(() => {
      button.textContent = label
      feedback.textContent = ''
    }, 2500)
  })
}

function initExamples() {
  bindGroup('case', (index) => {
    $$('.receipt').forEach((node, i) => (node.hidden = i !== index))
  })
  bindGroup('unit', (index) => {
    $$('[data-count]').forEach((node) => (node.textContent = index ? node.dataset.share : node.dataset.count))
    $('#metricNote').textContent = PAGE.units[index]
  })
  const experiment = $('#experiment')
  const toggle = $('#testBtn')
  function expand(open) {
    experiment.hidden = !open
    toggle.setAttribute('aria-expanded', String(open))
    toggle.textContent = PAGE.experiment[Number(open)]
    if (open) {
      experiment.focus({ preventScroll: true })
      experiment.scrollIntoView({ block: 'start' })
    }
  }
  toggle.addEventListener('click', () => expand(experiment.hidden))
  function revealTarget() {
    const target = document.getElementById(location.hash.slice(1))
    if (target === experiment) expand(true)
    openAnchorDetails(target)
  }
  revealTarget()
  window.addEventListener('hashchange', revealTarget)
  bindGroup('filter', (index) => {
    const count = [5, 9, 11, 16][index]
    $('#plan').textContent = PAGE.plans[index]
    $$('.index details').forEach((node, i) => {
      node.hidden = i >= count
      if (node.hidden) node.open = false
    })
  })
}

function initPrompts() {
  const copy = PAGE.copy
  const promptScenes = ['custom', 'mv', 'quote', 'existing']
  let activePromptIndex = 0
  const buttons = $$('[data-copy]')
  const resetters = buttons.map((button) => {
    const wrap = button.closest('.a7s-wish-wrap')
    const source = document.getElementById(button.dataset.copy)
    const feedback = $('.feedback', wrap)
    const label = $('span', button)
    let timer
    let dismissCleanup = null
    function detachDismiss() {
      if (dismissCleanup) {
        dismissCleanup()
        dismissCleanup = null
      }
    }
    function reset() {
      clearTimeout(timer)
      detachDismiss()
      label.textContent = copy.copyBtn
      button.classList.remove('copied')
      feedback.textContent = ''
      feedback.classList.add('sr')
      feedback.classList.remove('a7s-feedback-warn')
      wrap?.classList.remove('a7s-has-feedback')
    }
    function attachDismiss() {
      detachDismiss()
      const startScrollY = window.scrollY
      const shownAt = Date.now()
      const onKeyDown = (event) => {
        if (event.key === 'Tab') reset()
      }
      const onScroll = () => {
        if (Math.abs(window.scrollY - startScrollY) > 120 && Date.now() - shownAt >= 2500) reset()
      }
      document.addEventListener('keydown', onKeyDown)
      window.addEventListener('scroll', onScroll, { passive: true })
      dismissCleanup = () => {
        document.removeEventListener('keydown', onKeyDown)
        window.removeEventListener('scroll', onScroll)
      }
    }
    button.addEventListener('click', async () => {
      reset()
      const scene = button.dataset.copy === 'heroPrompt' ? 'hero' : (promptScenes[activePromptIndex] || 'custom')
      const text = source.textContent
      const ok = await copyTextWithFallback(text, null, source)
      if (ok) track('copy_start_prompt', { scene })
      if (source.textContent !== text) return
      button.classList.toggle('copied', ok)
      label.textContent = ok ? copy.copiedBtn : PAGE.controls?.manual || copy.copyBtn
      feedback.classList.remove('sr')
      feedback.classList.toggle('a7s-feedback-warn', !ok)
      feedback.textContent = ok ? copy.copiedMsg : copy.fallbackMsg
      wrap?.classList.add('a7s-has-feedback')
      if (ok) {
        attachDismiss()
        timer = setTimeout(reset, 8000)
      }
    })
    return reset
  })
  const select = bindGroup('prompt', (index) => {
    activePromptIndex = index
    const p = { before: PAGE.start.before, after: PAGE.start.after[index] }
    for (const source of $$('#heroPrompt, #command')) {
      source.replaceChildren(p.before, $('.doc-url', source), p.after)
    }
    resetters.forEach((reset) => reset())
  })
  for (const link of $$('[data-prompt]')) link.addEventListener('click', () => select(Number(link.dataset.prompt)))
}

initStickyHeader()
initMenus()
initLinkTracking()
if (PAGE?.start) {
  initPrompts()
  initChecks()
  initTheme()
  initExamples()
  if (PAGE.cases) initThreeCases()
}


function makeEl(tag, attrs = {}, ...children) {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue
    if (k === 'className') node.className = v
    else if (k === 'dataset') Object.assign(node.dataset, v)
    else node.setAttribute(k, v === true ? '' : String(v))
  }
  for (const child of children) {
    if (child == null) continue
    node.append(typeof child === 'string' ? document.createTextNode(child) : child)
  }
  return node
}

function makeSym(id) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('aria-hidden', 'true')
  const use = document.createElementNS(ns, 'use')
  use.setAttribute('href', `#a7s-i-${id}`)
  svg.append(use)
  return svg
}

function initThreeCases() {
  const section = $('#sample')
  if (!section || !PAGE?.cases) return
  const C = PAGE.cases
  const MEDIA = PAGE.caseMedia
  const fmt = (n) => n.toLocaleString('en-US')
  const money = (n) => '$' + fmt(n)

  let toastTimer
  function notify(msg, duration = 2400) {
    const toast = $('#a7s-toast')
    if (!toast) return
    clearTimeout(toastTimer)
    toast.textContent = msg
    toastTimer = setTimeout(() => {
      toast.textContent = ''
    }, duration)
  }

  // Case tabs & left column switcher
  const caseKeys = ['mv', 'quote', 'reconcile']
  const trackDemo = (demo, action) => track('demo_interact', { case: demo, demo, action })
  let activeCaseIdx = 0
  const tabs = $$('.a7s-tabs [role="tab"]', section)
  const movie = $('#a7s-movie')
  function chooseCase(idx) {
    activeCaseIdx = idx
    trackDemo(caseKeys[idx] || 'mv', 'switch_tab')
    tabs.forEach((tab, j) => {
      tab.setAttribute('aria-selected', String(j === idx))
      tab.tabIndex = j === idx ? 0 : -1
      const panel = document.getElementById(tab.getAttribute('aria-controls'))
      if (panel) panel.hidden = j !== idx
    })
    if (idx !== 0 && movie && !movie.paused) movie.pause()
    const p = C.products[idx]
    $('#a7s-case-product').textContent = p.product
    $('#a7s-case-pitch').textContent = p.pitch
    $('#a7s-case-person').textContent = p.person
    $('#a7s-case-job').textContent = p.job
    $('#a7s-case-quote').textContent = p.request
    $('#a7s-case-file').textContent = p.file
    $$('#a7s-case-portrait [data-avatar]').forEach((node, j) => (node.hidden = j !== idx))
    $$('#a7s-case-attachment [data-att-icon]').forEach((node, j) => (node.hidden = j !== idx))
    const priceEl = $('#a7s-case-price')
    const [priceBefore, priceAfter = ''] = p.priceTemplate.split('{price}')
    priceEl.replaceChildren(
      document.createTextNode(priceBefore),
      makeEl('strong', {}, p.priceValue),
      document.createTextNode(priceAfter),
    )
    const promptText = C.promptTemplate
      .replace('{url}', PAGE.startDocUrl)
      .replace('{product}', p.product)
      .replace('{task}', p.task)
      .replace('{billing}', p.billing)
    $('#a7s-case-prompt').textContent = promptText
    const inspect = $('#a7s-case-inspect')
    if (inspect) inspect.open = false
    $('#a7s-case-question').textContent = C.analysisPrefix + p.question
  }

  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => chooseCase(i))
    tab.addEventListener('keydown', (e) => {
      const next = { ArrowLeft: (i + 2) % 3, ArrowRight: (i + 1) % 3, Home: 0, End: 2 }[e.key]
      if (next != null) {
        e.preventDefault()
        chooseCase(next)
        tabs[next].focus()
      }
    })
  })

  function casePromptFor(idx) {
    const p = C.products[idx] || C.products[0]
    return C.promptTemplate
      .replace('{url}', PAGE.startDocUrl)
      .replace('{product}', p.product)
      .replace('{task}', p.task)
      .replace('{billing}', p.billing)
  }

  for (const btn of $$('[data-case-copy]', section)) {
    let btnTimer
    const labelSpan = $('span', btn)
    const defaultLabel = labelSpan?.textContent || ''
    btn.addEventListener('click', async () => {
      const targetId = btn.dataset.caseCopy
      const source = document.getElementById(targetId)
      if (!source) return
      const isDraft = targetId === 'a7s-draft'
      const caseIdx = btn.dataset.caseIndex != null ? Number(btn.dataset.caseIndex) : activeCaseIdx
      const text = isDraft ? source.textContent : casePromptFor(caseIdx)
      trackDemo(isDraft ? 'quote' : (caseKeys[caseIdx] || 'mv'), isDraft ? 'copy_draft' : 'copy_prompt')
      const ok = await copyTextWithFallback(text, null, source)
      if (ok) {
        notify(isDraft ? C.copiedDraftToast : PAGE.copy.copiedMsg, isDraft ? 2400 : 8000)
        if (!isDraft && labelSpan) {
          clearTimeout(btnTimer)
          btn.classList.add('copied')
          labelSpan.textContent = PAGE.copy.copiedBtn
          btnTimer = setTimeout(() => {
            btn.classList.remove('copied')
            labelSpan.textContent = defaultLabel
          }, 8000)
        }
      } else {
        notify(PAGE.copy.fallbackMsg, 4000)
      }
    })
  }

  $('#a7s-case-inspect summary', section)?.addEventListener('click', () => {
    trackDemo(caseKeys[activeCaseIdx] || 'mv', 'inspect_prompt')
  })

  initFilmCase(C.film, MEDIA, movie, notify, trackDemo)
  initOfferCase(C.offer, money, trackDemo)
  initBooksCase(C.books, fmt, trackDemo)
}

function initFilmCase(F, MEDIA, movie, notify, trackDemo) {
  const theater = $('#a7s-theater')
  const scrub = $('#a7s-scrub')
  const poster = $('#a7s-poster')
  const cover = $('#a7s-cover')
  const playBtn = $('#a7s-play')
  const soundBtn = $('#a7s-sound')
  const expandBtn = $('#a7s-expand')
  const saveMovie = $('#a7s-save-movie')
  const qualityEl = $('#a7s-quality')
  const clockEl = $('#a7s-clock')
  const shots = $$('.a7s-frames button')
  const formats = $$('[data-ratio]')
  if (!movie || !theater || !scrub) return

  let ratio = 'wide'
  let loadedRatio = ''
  let point = 0
  let idleTimer = 0
  const totalDur = () => (movie.duration > 0 && Number.isFinite(movie.duration) ? movie.duration : 15)
  const fmtClock = (sec) => '0:' + String(Math.floor(Math.max(0, sec))).padStart(2, '0')

  function syncTime(forcedTime) {
    const t = forcedTime != null ? forcedTime : movie.currentTime || point
    const dur = totalDur()
    theater.classList.toggle('a7s-midway', t > 0.2 && t < dur - 0.2)
    scrub.max = String(dur)
    scrub.value = String(t)
    scrub.style.setProperty('--a7s-scrub-pct', `${(100 * t) / dur}%`)
    clockEl.textContent = `${fmtClock(t)} / ${fmtClock(Math.round(dur))}`
    scrub.setAttribute(
      'aria-valuetext',
      F.scrubText.replace('{t}', t.toFixed(1)).replace('{total}', dur.toFixed(1)),
    )
    shots.forEach((btn, i) => {
      const start = Number(btn.dataset.time)
      const nextStart = shots[i + 1] ? Number(shots[i + 1].dataset.time) : Infinity
      btn.setAttribute('aria-current', String(t >= start && t < nextStart))
    })
  }

  function wakeControls() {
    clearTimeout(idleTimer)
    theater.classList.remove('a7s-quiet')
    idleTimer = setTimeout(() => {
      if (!movie.paused) theater.classList.add('a7s-quiet')
    }, 2000)
  }

  function syncPlayback() {
    const paused = movie.paused
    theater.classList.toggle('a7s-playing', !paused)
    const iconId = movie.ended ? 'repeat' : paused ? 'play' : 'pause'
    const btnLabel = movie.ended ? F.replayBtn : paused ? F.play : F.pause
    const coverLabel = movie.ended ? F.coverReplay : paused ? F.coverPlay : F.coverPause
    playBtn.replaceChildren(makeSym(iconId))
    playBtn.setAttribute('aria-label', btnLabel)
    cover.setAttribute('aria-label', coverLabel)
    cover.firstElementChild.replaceChildren(makeSym(iconId))
    wakeControls()
    syncTime()
  }

  const smallScreen = matchMedia('(max-width: 810px)')

  function videoUrl(r) {
    if (smallScreen.matches || navigator.connection?.saveData) {
      return r === 'tall' ? MEDIA.tallVideoSmall : MEDIA.wideVideoSmall
    }
    return r === 'tall' ? MEDIA.tallVideo : MEDIA.wideVideo
  }

  function ensureLoaded(targetTime) {
    if (loadedRatio === ratio && movie.getAttribute('src')) {
      if (targetTime != null) {
        movie.currentTime = Math.min(targetTime, totalDur())
        point = movie.currentTime
        syncTime()
      }
      return
    }
    const desiredTime = targetTime != null ? targetTime : point
    const wasMuted = movie.muted
    loadedRatio = ratio
    movie.src = videoUrl(ratio)
    movie.muted = wasMuted
    movie.onloadedmetadata = () => {
      if (desiredTime > 0) movie.currentTime = Math.min(desiredTime, totalDur())
      syncPlayback()
    }
    movie.load()
  }

  function recoverPlayback() {
    if (!loadedRatio) return
    poster.hidden = false
    loadedRatio = ''
    movie.removeAttribute('src')
    movie.load()
    syncPlayback()
    notify(F.playError)
  }

  function startPlay(targetTime) {
    ensureLoaded(targetTime)
    if (movie.ended && targetTime == null) movie.currentTime = 0
    movie.play().catch((err) => {
      if (err.name !== 'AbortError') recoverPlayback()
    })
  }

  function jumpTo(seconds) {
    const clamped = Math.max(0, Math.min(seconds, totalDur()))
    point = clamped
    if (loadedRatio === ratio && movie.getAttribute('src')) {
      movie.currentTime = clamped
      syncTime()
    } else {
      ensureLoaded(clamped)
      syncTime(clamped)
    }
    wakeControls()
  }

  function setRatio(nextRatio) {
    if (nextRatio === ratio) return
    const wasLoaded = Boolean(loadedRatio && movie.getAttribute('src'))
    const wasPlaying = !movie.paused
    if (wasLoaded && movie.readyState > 0) point = movie.currentTime
    if (wasPlaying) movie.pause()
    ratio = nextRatio
    const tall = ratio === 'tall'
    theater.classList.toggle('a7s-vertical', tall)
    formats.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.ratio === ratio)))
    poster.querySelector('source').media = tall ? 'all' : 'not all'
    poster.hidden = false
    saveMovie.href = tall ? MEDIA.tallVideo : MEDIA.wideVideo
    saveMovie.download = tall ? 'next-stop-vertical.mp4' : 'next-stop.mp4'
    qualityEl.textContent = tall ? F.qualityTall : F.qualityWide
    if (wasPlaying) startPlay()
    else if (wasLoaded) ensureLoaded()
    else syncTime(point)
  }

  function syncSound() {
    soundBtn.replaceChildren(makeSym(movie.muted ? 'mute' : 'volume'))
    soundBtn.setAttribute('aria-label', movie.muted ? F.unmute : F.mute)
  }

  function syncExpanded() {
    const active = Boolean(document.fullscreenElement) || theater.classList.contains('a7s-max')
    expandBtn.setAttribute('aria-label', active ? F.exitFullscreen : F.fullscreen)
    expandBtn.replaceChildren(makeSym(active ? 'collapse' : 'expand'))
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen()
    else if (theater.classList.contains('a7s-max')) {
      theater.classList.remove('a7s-max')
      syncExpanded()
    } else if (theater.requestFullscreen && document.fullscreenEnabled) {
      theater.requestFullscreen().catch(() => {
        theater.classList.add('a7s-max')
        syncExpanded()
      })
    } else if (movie.webkitEnterFullscreen) {
      ensureLoaded()
      movie.webkitEnterFullscreen()
    } else {
      theater.classList.add('a7s-max')
      syncExpanded()
    }
  }

  const togglePlay = () => {
    trackDemo('mv', 'toggle_play')
    return movie.paused ? startPlay() : movie.pause()
  }
  cover.addEventListener('click', togglePlay)
  playBtn.addEventListener('click', togglePlay)
  soundBtn.addEventListener('click', () => {
    trackDemo('mv', 'toggle_mute')
    movie.muted = !movie.muted
    syncSound()
  })
  $('#a7s-replay').addEventListener('click', () => {
    trackDemo('mv', 'replay')
    point = 0
    startPlay(0)
  })
  expandBtn.addEventListener('click', () => {
    trackDemo('mv', 'toggle_fullscreen')
    toggleFullscreen()
  })
  saveMovie.addEventListener('click', () => trackDemo('mv', 'download'))
  document.addEventListener('fullscreenchange', syncExpanded)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && theater.classList.contains('a7s-max')) {
      trackDemo('mv', 'exit_fullscreen')
      toggleFullscreen()
    }
  })
  theater.addEventListener('pointermove', wakeControls)
  theater.addEventListener('focusin', wakeControls)
  theater.addEventListener('pointerdown', wakeControls)
  theater.addEventListener('keydown', (e) => {
    if (e.target === scrub) return
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      trackDemo('mv', 'seek_key')
      const base = loadedRatio === ratio && movie.getAttribute('src') ? movie.currentTime : point
      jumpTo(base + (e.key === 'ArrowLeft' ? -1 : 1))
    }
  })
  // A paused seek can display a frame without ever firing "playing".
  function revealFrame() {
    if (loadedRatio !== ratio || !movie.currentSrc || movie.currentSrc !== movie.src || movie.error) return
    if (!movie.seeking && movie.readyState >= movie.HAVE_CURRENT_DATA) poster.hidden = true
  }
  movie.addEventListener('playing', revealFrame)
  movie.addEventListener('seeked', revealFrame)
  movie.addEventListener('error', recoverPlayback)
  movie.addEventListener('play', syncPlayback)
  movie.addEventListener('pause', syncPlayback)
  movie.addEventListener('ended', syncPlayback)
  movie.addEventListener('timeupdate', () => syncTime())
  movie.addEventListener('volumechange', syncSound)
  scrub.addEventListener('input', () => jumpTo(Number(scrub.value)))
  scrub.addEventListener('change', () => trackDemo('mv', 'scrub'))
  shots.forEach((btn) => {
    btn.addEventListener('click', () => {
      trackDemo('mv', 'jump_shot')
      const t = Number(btn.dataset.time)
      point = t
      startPlay(t)
    })
  })
  formats.forEach((btn) =>
    btn.addEventListener('click', () => {
      trackDemo('mv', 'switch_ratio')
      setRatio(btn.dataset.ratio)
    }),
  )
  syncTime(0)
  syncSound()
}

function initOfferCase(O, money, trackDemo) {
  const prices = [1200, 600, 500, 900]
  const checks = $$('#a7s-rights input[type="checkbox"]')
  const allBtn = $('#a7s-all')
  const limitedBtn = $('#a7s-limited')
  const amountEl = $('#a7s-amount')
  const diffEl = $('#a7s-diff')
  const commentEl = $('#a7s-comment')
  const draftEl = $('#a7s-draft')
  const previewBtn = $('#a7s-preview')
  const dialog = $('#a7s-offer-preview')
  const previewBody = $('#a7s-preview-body')
  const closeBtn = $('#a7s-preview-close')
  const exportBtn = $('#a7s-export-offer')
  if (!checks.length || !amountEl || !dialog) return

  const selection = () => [true, ...checks.map((box) => box.checked)]

  function updateQuote() {
    const picked = selection()
    const total = prices.reduce((sum, v, i) => sum + (picked[i] ? v : 0), 0)
    const diff = total - 2000
    const chosen = O.draftItemNames.filter((_, i) => picked[i]).join(O.listJoin)
    const omitted = O.draftItemNames.filter((_, i) => !picked[i]).join(O.listJoin)
    allBtn.setAttribute('aria-pressed', String(picked.every(Boolean)))
    limitedBtn.setAttribute('aria-pressed', String(picked[1] && !picked[2] && !picked[3]))
    amountEl.textContent = money(total)
    diffEl.textContent = (diff > 0 ? O.overBudget : O.underBudget).replace('{diff}', money(Math.abs(diff)))
    diffEl.classList.toggle('a7s-ok', diff <= 0)
    commentEl.textContent = diff > 0 ? O.commentOver : O.commentUnder.replace('{omitted}', omitted)
    const tmpl = omitted ? O.draftPartial : O.draftAll
    draftEl.textContent = tmpl
      .replace('{chosen}', chosen)
      .replace('{total}', money(total))
      .replace('{omitted}', omitted)
  }

  checks.forEach((box) =>
    box.addEventListener('change', () => {
      trackDemo('quote', 'toggle_right')
      updateQuote()
    }),
  )
  allBtn.addEventListener('click', () => {
    trackDemo('quote', 'preset_all')
    checks.forEach((box) => (box.checked = true))
    updateQuote()
  })
  limitedBtn.addEventListener('click', () => {
    trackDemo('quote', 'preset_limited')
    checks.forEach((box, i) => (box.checked = i === 0))
    updateQuote()
  })
  updateQuote()

  function renderBrandPreview() {
    const picked = selection()
    const totalOut = makeEl('output', { id: 'a7s-pv-total' })
    const pvChecks = []
    const rowsWrap = makeEl('div')
    const recalc = () => {
      const sum = prices.reduce((acc, v, i) => acc + (!i || pvChecks[i - 1].checked ? v : 0), 0)
      totalOut.textContent = money(sum)
    }
    O.rights.forEach(([name, note], i) => {
      const textWrap = makeEl('span', {}, name, makeEl('small', {}, note))
      const priceNode = makeEl('b', {}, money(prices[i]))
      if (i === 0) {
        rowsWrap.append(
          makeEl('div', { className: 'a7s-pv-row' }, makeEl('span', { className: 'a7s-pv-fixed', 'aria-label': O.fixedAria }, '✓'), textWrap, priceNode),
        )
      } else {
        const input = makeEl('input', { type: 'checkbox' })
        input.checked = picked[i]
        pvChecks.push(input)
        const label = makeEl('label', { className: 'a7s-pv-row' + (picked[i] ? '' : ' a7s-unchecked') }, input, textWrap, priceNode)
        input.addEventListener('change', () => {
          trackDemo('quote', 'toggle_preview_right')
          label.classList.toggle('a7s-unchecked', !input.checked)
          recalc()
        })
        rowsWrap.append(label)
      }
    })
    recalc()
    previewBody.replaceChildren(
      makeEl('div', { className: 'a7s-pv-head' }, makeEl('b', {}, O.previewHeaderBrand), makeEl('small', {}, O.previewHeaderMeta)),
      makeEl('h3', { className: 'a7s-pv-title' }, O.previewHeading),
      makeEl('p', { className: 'a7s-pv-intro' }, O.previewIntro),
      rowsWrap,
      makeEl('div', { className: 'a7s-pv-foot' }, makeEl('span', {}, O.previewTotalLabel), totalOut),
      makeEl('p', { className: 'a7s-pv-note' }, O.previewNote),
    )
  }

  previewBtn.addEventListener('click', () => {
    trackDemo('quote', 'open_preview')
    renderBrandPreview()
    dialog.showModal()
    closeBtn.focus()
  })
  closeBtn.addEventListener('click', () => dialog.close())
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close()
  })
  dialog.addEventListener('close', () => trackDemo('quote', 'close_preview'))

  function buildStandaloneHtml() {
    const safe = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    const picked = selection()
    const payload = JSON.stringify(O.rights.map(([name, note], i) => [name, prices[i], note, picked[i]])).replaceAll('<', '\\u003c')
    return `<!doctype html>
<html lang="${safe(PAGE.lang || 'en')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${safe(O.title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#fbfaf7;color:#24231f;font:15px/1.6 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif}
main{margin:auto;width:min(100%,590px);padding:clamp(18px,5vw,35px)}
header,label,.base,footer{display:flex;align-items:center;gap:14px;border-bottom:1px solid #ddd7ca;padding:17px 0}
header{justify-content:space-between;padding-top:0;border-color:#29251d}
header b{color:#b84120}small,aside{display:block;font-size:13px;color:#5b554a}
h1{font:700 clamp(24px,6vw,32px)/1.3 'Songti SC',STSong,Georgia,serif;margin:22px 0 5px}
p{font-size:14px;margin:0 0 15px;color:#4a453c}
label,input{cursor:pointer}input,.fixed{width:19px;height:19px;margin:0;accent-color:#b84120}
.fixed{text-align:center;font-size:13px}label b,.base b{margin-left:auto;font:500 16px ui-monospace,Menlo,monospace}
label:has(:not(:checked)) input:not(:checked)~b{color:#655e52;text-decoration:line-through}
footer{border:0;justify-content:space-between}output{font:700 31px Georgia,serif;color:#b84120}
@media print{main{padding:0}input{appearance:none}input:checked:before{content:"✓"}}
</style></head>
<body><main><header><b>${safe(O.previewHeaderBrand)}</b><small>${safe(O.previewHeaderMeta)}</small></header>
<h1>${safe(O.previewHeading)}</h1><p>${safe(O.previewIntro)}</p>
<div id="items"></div><footer>${safe(O.previewTotalLabel)} <output id="total"></output></footer>
<aside>${safe(O.previewNote)}</aside></main>
<script>
const rows=${payload};
const money=n=>'$'+n.toLocaleString('en-US');
const box=document.getElementById('items');
rows.forEach(([name,n,desc,picked],i)=>{
 const row=document.createElement(i?'label':'div');
 if(!i)row.className='base';
 if(i){const cb=document.createElement('input');cb.type='checkbox';cb.checked=picked;row.append(cb)}
 else{const fx=document.createElement('span');fx.className='fixed';fx.textContent='✓';row.append(fx)}
 const sp=document.createElement('span');sp.textContent=name;
 const sm=document.createElement('small');sm.textContent=desc;sp.append(sm);
 const b=document.createElement('b');b.textContent=money(n);
 row.append(sp,b);box.append(row);
});
const checks=[...box.querySelectorAll('input')];
function calc(){document.getElementById('total').value=money(rows.reduce((sum,r,i)=>sum+(!i||checks[i-1].checked?r[1]:0),0))}
box.addEventListener('change',calc);calc();
</script></body></html>`
  }

  exportBtn.addEventListener('click', () => {
    trackDemo('quote', 'export_html')
    const href = URL.createObjectURL(new Blob([buildStandaloneHtml()], { type: 'text/html;charset=utf-8' }))
    const link = makeEl('a', { href, download: O.downloadFile })
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(href), 60000)
  })
}

function initBooksCase(B, fmt, trackDemo) {
  const grid = $('#a7s-grid')
  const titleBar = $('#a7s-ledger-title')
  const proofEl = $('#a7s-proof')
  const filterBtns = $$('#a7s-filters [data-filter]')
  const pageBtns = $$('#a7s-pages [data-page]')
  if (!grid || !titleBar || !proofEl) return

  const rawWorkbook = [
    { amount: 4800, received: 4800, refund: 0, next: false, due: '2026-11-05', payment: '2026-11-01', ref: 'S-2611-01', arrived: '2026-11-05' },
    { amount: 5300, received: 5300, refund: 0, next: false, due: '2026-11-09', payment: '2026-11-03', ref: 'S-2611-02', arrived: '2026-11-09' },
    { amount: 2600, received: 2600, refund: 0, next: false, due: '2026-11-10', payment: '2026-11-04', ref: 'S-2611-03', arrived: '2026-11-10' },
    { amount: 7200, received: 7200, refund: 0, next: false, due: '2026-11-12', payment: '2026-11-06', ref: 'S-2611-04', arrived: '2026-11-12' },
    { amount: 3900, received: 3900, refund: 0, next: false, due: '2026-11-13', payment: '2026-11-09', ref: 'S-2611-05', arrived: '2026-11-13' },
    { amount: 4100, received: 4100, refund: 0, next: false, due: '2026-11-17', payment: '2026-11-11', ref: 'S-2611-06', arrived: '2026-11-17' },
    { amount: 6800, received: 6800, refund: 0, next: false, due: '2026-11-19', payment: '2026-11-13', ref: 'S-2611-07', arrived: '2026-11-19' },
    { amount: 5300, received: 5300, refund: 0, next: false, due: '2026-11-20', payment: '2026-11-16', ref: 'S-2611-08', arrived: '2026-11-20' },
    { amount: 3900, received: 0, refund: 0, next: true, due: '2026-12-02', payment: '2026-11-25' },
    { amount: 2500, received: 0, refund: 0, next: true, due: '2026-12-04', payment: '2026-11-27' },
    { amount: 1800, received: 0, refund: 1800, next: false, due: '2026-11-25', payment: '2026-11-19', refundRef: 'R-2611-01', refunded: '2026-11-23' },
    { amount: 440, received: 0, refund: 0, next: false, due: '2026-11-26', payment: '2026-11-20' },
  ]
  const orders = rawWorkbook.map((o, i) => ({
    ...o,
    k: o.received ? 0 : o.next ? 1 : o.refund ? 2 : 3,
    id: 'O-' + String(i + 1).padStart(3, '0'),
  }))
  const byKind = (k) => orders.filter((o) => o.k === k)
  const sum = (rows) => rows.reduce((acc, o) => acc + o.amount, 0)
  const diffOrders = orders.filter((o) => o.k !== 0)
  const findOrder = (id) => orders.find((o) => o.id === id)

  let sheet = 0
  let filter = 0
  let activeId = ''

  function makeOrderButton(id) {
    const btn = makeEl('button', { type: 'button', dataset: { id } }, id)
    btn.addEventListener('click', () => {
      trackDemo('reconcile', 'select_order')
      if (sheet === 0) {
        const rec = findOrder(id)
        if (rec) openSheet(1, rec.k, id)
        grid.focus({ preventScroll: true })
      } else {
        activeId = id
        renderProof()
      }
    })
    return btn
  }

  function renderProof() {
    const rec = findOrder(activeId)
    $$('#a7s-grid tbody tr').forEach((tr) => {
      const btn = tr.querySelector('[data-id]')
      tr.classList.toggle('a7s-selected', Boolean(rec && btn && btn.dataset.id === activeId))
    })
    if (!rec) {
      const [lead, text] = B.sheetHints[sheet]
      proofEl.replaceChildren(makeEl('b', {}, lead), document.createTextNode(text))
      return
    }
    const evidence = [
      rec.due ? B.proofDue.replace('{v}', rec.due) : '',
      rec.ref ? B.proofRef.replace('{v}', rec.ref) : '',
      rec.refundRef ? B.proofRefundRef.replace('{v}', rec.refundRef) : '',
    ].filter(Boolean)
    const calc = B.proofCalc
      .replace('{amount}', fmt(rec.amount))
      .replace('{received}', fmt(rec.received))
      .replace('{diff}', fmt(rec.amount - rec.received))
    const detail = (evidence.length ? evidence.join(B.proofJoin) + ' ' : '') + B.explanations[rec.k]
    const tracePages = [1, 3, 4, 5].filter((i) => i !== sheet && (i !== 4 || rec.k === 2) && (i !== 5 || rec.k === 0))
    const traceRow = makeEl(
      'div',
      { className: 'a7s-trace-row' },
      ...tracePages.map((targetSheet) => {
        const btn = makeEl('button', { type: 'button', dataset: { trace: targetSheet } }, B.proofTrace.replace('{page}', B.pages[targetSheet]))
        btn.addEventListener('click', () => {
          trackDemo('reconcile', 'trace_sheet')
          openSheet(targetSheet, 0, rec.id)
          const row = $('#a7s-grid tr.a7s-selected')
          if (row) {
            grid.scrollTop = row.getBoundingClientRect().top - grid.getBoundingClientRect().top - 51
            row.querySelector('button')?.focus({ preventScroll: true })
          }
        })
        return btn
      }),
    )
    proofEl.replaceChildren(makeEl('b', {}, rec.id), document.createTextNode(calc + ' ' + detail), traceRow)
  }

  function renderBook() {
    filterBtns.forEach((btn) => btn.setAttribute('aria-pressed', String(Number(btn.dataset.filter) === filter)))
    pageBtns.forEach((btn) => btn.setAttribute('aria-pressed', String(Number(btn.dataset.page) === sheet)))

    let rows = orders
    if (sheet === 1 && filter) rows = byKind(filter)
    if (sheet === 2) rows = byKind(3)
    if (sheet === 4) rows = byKind(2)
    if (sheet === 5) rows = byKind(0)

    let head
    let bodyRows
    if (sheet === 0) {
      head = B.headersSummary
      bodyRows = [1, 2, 3].map((k) => {
        const list = byKind(k)
        const drillBtn = makeEl('button', { type: 'button', dataset: { drill: k } }, B.kinds[k])
        drillBtn.addEventListener('click', () => {
          trackDemo('reconcile', 'drill_category')
          openSheet(1, k)
        })
        const idCell = makeEl('td')
        list.forEach((o, idx) => {
          if (idx > 0) idCell.append(document.createTextNode(B.orderJoin))
          idCell.append(makeOrderButton(o.id))
        })
        return makeEl('tr', {}, makeEl('td', {}, drillBtn), makeEl('td', {}, fmt(sum(list))), makeEl('td', {}, String(list.length)), idCell)
      })
    } else {
      let matrix
      if (sheet === 3) {
        head = B.headersOrders
        matrix = rows.map((o) => [o.id, o.amount, o.payment, o.due, B.reasons[o.k]])
      } else if (sheet === 4) {
        head = B.headersRefunds
        matrix = rows.map((o) => [o.id, o.refund, B.fullRefundStatus, o.refundRef || '', o.refunded || ''])
      } else if (sheet === 5) {
        head = B.headersSettlements
        matrix = rows.map((o) => [o.id, o.received, o.arrived || '2026-11', o.ref || ''])
      } else {
        head = B.headersDetail
        matrix = rows.map((o) => [o.id, o.amount, o.received, o.amount - o.received, B.kinds[o.k]])
      }
      bodyRows = matrix.map((cells) =>
        makeEl(
          'tr',
          { className: cells[0] === activeId ? 'a7s-selected' : '' },
          ...cells.map((val, colIdx) =>
            makeEl('td', {}, colIdx === 0 && findOrder(val) ? makeOrderButton(val) : typeof val === 'number' ? fmt(val) : String(val)),
          ),
        ),
      )
    }

    const titleText =
      sheet === 0
        ? B.summaryTitle.replace('{n}', String(diffOrders.length))
        : B.sheetTitle.replace('{name}', filter ? B.kinds[filter] : B.pages[sheet]).replace('{n}', String(rows.length))
    if (filter || sheet === 2) {
      const resetBtn = makeEl('button', { type: 'button', id: 'a7s-reset-filter' }, B.resetFilter)
      resetBtn.addEventListener('click', () => {
        trackDemo('reconcile', 'reset_filter')
        openSheet(1)
      })
      titleBar.replaceChildren(makeEl('b', {}, titleText), resetBtn)
    } else {
      titleBar.replaceChildren(makeEl('b', {}, titleText), makeEl('small', {}, B.clickOrderHint))
    }

    const table = makeEl(
      'table',
      { 'aria-label': B.pages[sheet] },
      makeEl('thead', {}, makeEl('tr', {}, ...head.map((col) => makeEl('th', { scope: 'col' }, col)))),
      makeEl('tbody', {}, ...bodyRows),
    )
    grid.dataset.sheet = String(sheet)
    grid.replaceChildren(table)
    grid.scrollTop = 0
    grid.scrollLeft = 0
    renderProof()
  }

  function openSheet(nextSheet, nextFilter = 0, nextId = '') {
    sheet = nextSheet
    filter = nextFilter
    activeId = nextId || (nextSheet === 2 ? 'O-012' : nextFilter ? byKind(nextFilter)[0].id : '')
    renderBook()
  }

  pageBtns.forEach((btn) =>
    btn.addEventListener('click', () => {
      trackDemo('reconcile', 'switch_sheet')
      openSheet(Number(btn.dataset.page))
    }),
  )
  filterBtns.forEach((btn) =>
    btn.addEventListener('click', () => {
      trackDemo('reconcile', 'filter_category')
      const k = Number(btn.dataset.filter)
      if (filter === k) openSheet(0)
      else openSheet(1, k)
    }),
  )
  $('#a7s-save-books')?.addEventListener('click', () => trackDemo('reconcile', 'download'))
  openSheet(0)
}
