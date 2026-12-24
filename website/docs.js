// Docs progressive enhancement. Vanilla JS, CSP script-src 'self', zero innerHTML.
(() => {
  const $ = (s, r = document) => r.querySelector(s)
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s))
  const txt = (s) => document.createTextNode(s)
  const on = (t, ev, fn) => t?.addEventListener(ev, fn)
  const plainClick = (e) => !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0
  const dataEl = $('#a7s-docs-data')
  const CFG = dataEl ? JSON.parse(dataEl.textContent) : null
  if (!CFG) return
  const L = CFG.labels || {}

  // Theme
  const themeBtn = $('#docsThemeBtn'), media = matchMedia('(prefers-color-scheme: dark)')
  let themeChoice
  try { themeChoice = sessionStorage.getItem('builder-theme') } catch {}
  const applyTheme = () => {
    const dark = themeChoice ? themeChoice === 'dark' : media.matches
    const mode = dark ? 'dark' : 'light'
    document.documentElement.dataset.theme = document.body.dataset.theme = mode
    if (themeBtn) {
      const span = $('span', themeBtn)
      if (span) span.textContent = dark ? L.themeLight : L.themeDark
      themeBtn.setAttribute('aria-label', dark ? L.themeLightAria : L.themeDarkAria)
    }
  }
  on(themeBtn, 'click', () => {
    themeChoice = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
    try { sessionStorage.setItem('builder-theme', themeChoice) } catch {}
    applyTheme()
  })
  on(media, 'change', applyTheme)
  applyTheme()

  const h2s = $$('.a7s-prose h2[id]')
  const curSec = () => {
    if (!h2s.length) return 0
    if (location.hash.length > 1) {
      const sm = /^#s-(\d+)$/.exec(location.hash)
      const hi = sm ? Number(sm[1]) - 1 : h2s.findIndex((el) => {
        try { return el.id === decodeURIComponent(location.hash.slice(1)) } catch { return false }
      })
      if (hi >= 0 && hi < h2s.length) {
        const t = h2s[hi].getBoundingClientRect().top
        if (t >= -80 && t <= innerHeight * 0.75) return hi + 1
      }
    }
    let idx = 0
    for (let i = 0; i < h2s.length; i++) if (h2s[i].getBoundingClientRect().top <= 220) idx = i + 1
    return idx
  }
  const langBox = $('#docsLanguages')
  const langLinks = langBox ? $$('a[data-lang]', langBox) : []
  const syncLangHashes = () => {
    const n = curSec()
    for (const a of langLinks) a.setAttribute('href', (a.getAttribute('href') || '').split('#')[0] + (n ? `#s-${n}` : ''))
  }
  on(langBox, 'toggle', () => { if (langBox.open) syncLangHashes() })
  for (const a of langLinks) {
    on(a, 'click', () => {
      syncLangHashes()
      const code = a.dataset.lang
      if (!/^[a-z]{2}$/.test(code || '')) return
      document.cookie = `a7s_builder_lang=${code}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`
    })
  }
  const initSec = /^#s-(\d+)$/.exec(location.hash)
  if (initSec && h2s[Number(initSec[1]) - 1]) {
    requestAnimationFrame(() => h2s[Number(initSec[1]) - 1].scrollIntoView({ behavior: 'instant', block: 'start' }))
  }
  const mobToc = $('.a7s-mobile-toc')
  on(mobToc, 'click', (e) => { if (e.target.closest?.('a[href^="#"]')) mobToc.open = false })
  const searchKbd = $('#docsSearchBtn kbd')
  if (searchKbd && !/Mac|iPhone|iPad|iPod/i.test(navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || '')) {
    searchKbd.textContent = 'Ctrl K'
  }
  on(document, 'click', (e) => {
    if (langBox?.open && !e.target.closest('#docsLanguages')) langBox.open = false
  })
  on(langBox, 'keydown', (e) => {
    if (!langBox.open) return
    const i = langLinks.indexOf(document.activeElement)
    if (e.key === 'Escape') { langBox.open = false; $('summary', langBox)?.focus(); e.preventDefault() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); langLinks[(i + 1 + langLinks.length) % langLinks.length]?.focus() }
    else if (e.key === 'ArrowUp') { e.preventDefault(); langLinks[(i - 1 + langLinks.length) % langLinks.length]?.focus() }
  })

  async function copyText(text) {
    try {
      if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true }
    } catch {}
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none'
    document.body.append(ta)
    ta.select()
    let ok = false
    try { ok = document.execCommand('copy') } catch {}
    ta.remove()
    return ok
  }
  function flash(btn, doneText, idleText) {
    const label = btn.dataset.flashSpan ? $('span', btn) : btn
    if (!label) return
    clearTimeout(btn._t)
    btn.classList.add('is-copied')
    label.textContent = doneText
    btn._t = setTimeout(() => { btn.classList.remove('is-copied'); label.textContent = idleText }, 1800)
  }

  let rawPromise
  const loadRawMd = () => {
    if (!CFG.rawUrl) return Promise.resolve('')
    return (rawPromise ||= fetch(CFG.rawUrl, { headers: { Accept: 'text/markdown' } }).then((r) => {
      if (!r.ok) throw new Error('HTTP ' + r.status)
      return r.text()
    }).catch((err) => { rawPromise = null; throw err }))
  }

  function sliceSection(raw, idx) {
    const lines = raw.replace(/\r\n?/g, '\n').split('\n')
    let fence = null, seen = -1, start = -1, lvl = 0
    const bodyStart = lines.findIndex((l, i) => i > 0 && l === '')
    const scanFrom = bodyStart >= 0 && /^Canonical:/i.test(lines[0] || '') ? bodyStart + 1 : 0
    for (let i = scanFrom; i < lines.length; i++) {
      const t = lines[i].trimStart()
      if (!fence) {
        const m = t.match(/^(`{3,}|~{3,})/)
        if (m && !(m[1][0] === '`' && t.slice(m[1].length).includes('`'))) { fence = m[1]; continue }
      } else {
        if (new RegExp(`^${fence[0]}{${fence.length},}\\s*$`).test(t)) fence = null
        continue
      }
      const h = /^(#{1,4})\s+/.exec(t)
      if (!h) continue
      const n = h[1].length
      if (start >= 0 && n <= lvl) return lines.slice(start, i).join('\n').trim()
      if (n === 2 || n === 3) {
        seen++
        if (start < 0 && seen === idx) { start = i; lvl = n }
      }
    }
    return start >= 0 ? lines.slice(start).join('\n').trim() : ''
  }

  const copyAgentBtn = $('#copyAgentBtn')
  on(copyAgentBtn, 'click', async () => {
    try {
      const ok = await copyText(await loadRawMd())
      flash(copyAgentBtn, ok ? L.copiedForAgent : L.copyFailed, L.copyForAgent)
    } catch { flash(copyAgentBtn, L.copyFailed, L.copyForAgent) }
  })

  on(document, 'click', async (e) => {
    const codeBtn = e.target.closest?.('.a7s-copy-code')
    if (codeBtn) {
      const code = codeBtn.closest('.a7s-code-block')?.querySelector('code')?.textContent || ''
      flash(codeBtn, (await copyText(code)) ? L.copiedCode : L.copyFailed, L.copyCode)
      return
    }
    const linkBtn = e.target.closest?.('[data-copy-link]')
    if (linkBtn) {
      flash(linkBtn, (await copyText(location.origin + location.pathname + '#' + linkBtn.dataset.copyLink)) ? L.copiedLink : L.copyFailed, L.copyLink)
      return
    }
    const secBtn = e.target.closest?.('[data-copy-section]')
    if (secBtn) {
      try {
        const md = sliceSection(await loadRawMd(), Number(secBtn.dataset.headingIdx))
        flash(secBtn, md && (await copyText(md)) ? L.copiedSection : L.copyFailed, L.copySection)
      } catch { flash(secBtn, L.copyFailed, L.copySection) }
    }
  })

  const tocLinks = $$('.a7s-docs-toc a[href^="#"]')
  if (tocLinks.length && 'IntersectionObserver' in window) {
    const byId = new Map(tocLinks.map((a) => [a.getAttribute('href').slice(1), a]))
    const io = new IntersectionObserver((entries) => {
      const hit = entries.find((x) => x.isIntersecting)
      if (!hit) return
      for (const a of tocLinks) a.removeAttribute('aria-current')
      byId.get(hit.target.id)?.setAttribute('aria-current', 'location')
    }, { rootMargin: '-76px 0px -68% 0px' })
    for (const id of byId.keys()) { const el = document.getElementById(id); if (el) io.observe(el) }
  }

  const lb = $('#docsLightbox'), lbImg = $('#docsLightboxImg'), lbCap = $('#docsLightboxCap'), lbClose = $('#docsLightboxClose')
  let lbTrigger = null
  if (lb && lbImg) {
    on(document, 'click', (e) => {
      if (!plainClick(e)) return
      const a = e.target.closest?.('a.a7s-zoom')
      const href = a?.getAttribute('href')
      if (!href) return
      e.preventDefault()
      lbTrigger = a
      const alt = $('img', a)?.getAttribute('alt') || ''
      lbImg.src = href
      lbImg.alt = alt
      if (lbCap) lbCap.textContent = alt
      if (!lb.open) lb.showModal()
      lbClose?.focus()
    })
    on(lbClose, 'click', () => lb.close())
    on(lb, 'click', (e) => { if (e.target === lb) lb.close() })
    on(lb, 'close', () => { lbTrigger?.focus(); lbTrigger = null })
  }

  const dlg = $('#docsSearchDialog'), openBtn = $('#docsSearchBtn'), input = $('#docsSearchInput'), results = $('#docsSearchResults'), countEl = $('#docsSearchCount')
  if (!dlg || !input || !results || !CFG.searchUrl || !CFG.searchJsUrl) return

  let searchApi = null, searchLoadPromise = null
  const showSearchStatus = (text, retry) => {
    const p = document.createElement('p')
    p.className = 'a7s-search-empty'
    p.textContent = text
    results.replaceChildren(p)
    if (retry) {
      const again = document.createElement('button')
      again.type = 'button'
      again.className = 'a7s-search-retry'
      again.textContent = L.searchRetry || 'Try again'
      on(again, 'click', openSearch)
      results.append(again)
    }
    if (countEl) countEl.textContent = ''
  }

  const loadSearchEngine = () => {
    if (searchApi) return Promise.resolve(searchApi)
    if (searchLoadPromise) return searchLoadPromise
    searchLoadPromise = new Promise((resolve, reject) => {
      if (typeof window.__a7sDocsSearchInit === 'function') {
        resolve()
        return
      }
      const s = document.createElement('script')
      s.src = CFG.searchJsUrl
      s.async = true
      s.onload = () => (typeof window.__a7sDocsSearchInit === 'function' ? resolve() : reject(new Error('search init missing')))
      s.onerror = () => reject(new Error('search script load failed'))
      document.head.append(s)
    }).then(() => {
      searchApi ||= window.__a7sDocsSearchInit({ CFG, L, dlg, input, results, countEl })
      return searchApi
    }).catch((err) => {
      searchLoadPromise = null
      throw err
    })
    return searchLoadPromise
  }

  async function openSearch() {
    if (!dlg.open) dlg.showModal()
    input.focus()
    if (!searchApi) showSearchStatus(L.searchLoading || 'Loading…')
    try {
      const api = await loadSearchEngine()
      await api.open()
    } catch {
      showSearchStatus(L.searchError || 'Search failed to load.', true)
    }
  }

  on(openBtn, 'click', openSearch)
  on($('#docsSearchClose'), 'click', () => dlg.close())
  on(dlg, 'click', (e) => { if (e.target === dlg) dlg.close() })
  on(document, 'keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault()
      dlg.open ? dlg.close() : openSearch()
    }
  })
})()
