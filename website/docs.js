// Progressive enhancement for A7s Builder docs. Vanilla JS, CSP script-src 'self', zero innerHTML.
(() => {
  const $ = (s, r = document) => r.querySelector(s)
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s))
  const dataEl = $('#a7s-docs-data')
  const CFG = dataEl ? JSON.parse(dataEl.textContent) : null
  if (!CFG) return
  const L = CFG.labels || {}

  // Theme toggle (shared with homepage via sessionStorage['builder-theme'])
  const themeBtn = $('#docsThemeBtn')
  const media = matchMedia('(prefers-color-scheme: dark)')
  let themeChoice
  try { themeChoice = sessionStorage.getItem('builder-theme') } catch {}
  const applyTheme = () => {
    const dark = themeChoice ? themeChoice === 'dark' : media.matches
    const mode = dark ? 'dark' : 'light'
    document.documentElement.dataset.theme = mode
    document.body.dataset.theme = mode
    if (themeBtn) {
      const span = $('span', themeBtn)
      if (span) span.textContent = dark ? L.themeLight : L.themeDark
      themeBtn.setAttribute('aria-label', dark ? L.themeLightAria : L.themeDarkAria)
    }
  }
  themeBtn?.addEventListener('click', () => {
    themeChoice = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
    try { sessionStorage.setItem('builder-theme', themeChoice) } catch {}
    applyTheme()
  })
  media.addEventListener('change', applyTheme)
  applyTheme()

  // Explicit language switcher (cookie written ONLY on user click)
  const langBox = $('#docsLanguages')
  const langLinks = langBox ? $$('a[data-lang]', langBox) : []
  for (const a of langLinks) {
    a.addEventListener('click', () => {
      const code = a.dataset.lang
      if (!/^[a-z]{2}$/.test(code || '')) return
      const sec = location.protocol === 'https:' ? '; Secure' : ''
      document.cookie = `a7s_builder_lang=${code}; Path=/; Max-Age=31536000; SameSite=Lax${sec}`
    })
  }
  document.addEventListener('click', (e) => {
    if (langBox?.open && !e.target.closest('#docsLanguages')) langBox.open = false
  })
  langBox?.addEventListener('keydown', (e) => {
    if (!langBox.open) return
    const i = langLinks.indexOf(document.activeElement)
    if (e.key === 'Escape') { langBox.open = false; $('summary', langBox)?.focus(); e.preventDefault() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); langLinks[(i + 1 + langLinks.length) % langLinks.length]?.focus() }
    else if (e.key === 'ArrowUp') { e.preventDefault(); langLinks[(i - 1 + langLinks.length) % langLinks.length]?.focus() }
  })

  // Clipboard helper with execCommand fallback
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

  // Lazy cached raw Markdown loader
  let rawPromise
  const loadRawMd = () => {
    if (!CFG.rawUrl) return Promise.resolve('')
    return (rawPromise ||= fetch(CFG.rawUrl, { headers: { Accept: 'text/markdown' } }).then(r => {
      if (!r.ok) throw new Error('HTTP ' + r.status)
      return r.text()
    }).catch(err => { rawPromise = null; throw err }))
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

  // Copy for Agent, Copy code, Copy link, Copy section
  const copyAgentBtn = $('#copyAgentBtn')
  copyAgentBtn?.addEventListener('click', async () => {
    try {
      const ok = await copyText(await loadRawMd())
      flash(copyAgentBtn, ok ? L.copiedForAgent : L.copyFailed, L.copyForAgent)
    } catch {
      flash(copyAgentBtn, L.copyFailed, L.copyForAgent)
    }
  })

  document.addEventListener('click', async (e) => {
    const codeBtn = e.target.closest?.('.a7s-copy-code')
    if (codeBtn) {
      const code = codeBtn.closest('.a7s-code-block')?.querySelector('code')?.textContent || ''
      flash(codeBtn, (await copyText(code)) ? L.copiedCode : L.copyFailed, L.copyCode)
      return
    }
    const linkBtn = e.target.closest?.('[data-copy-link]')
    if (linkBtn) {
      const url = location.origin + location.pathname + '#' + linkBtn.dataset.copyLink
      flash(linkBtn, (await copyText(url)) ? L.copiedLink : L.copyFailed, L.copyLink)
      return
    }
    const secBtn = e.target.closest?.('[data-copy-section]')
    if (secBtn) {
      try {
        const md = sliceSection(await loadRawMd(), Number(secBtn.dataset.headingIdx))
        flash(secBtn, md && (await copyText(md)) ? L.copiedSection : L.copyFailed, L.copySection)
      } catch {
        flash(secBtn, L.copyFailed, L.copySection)
      }
    }
  })

  // Right TOC scroll-spy
  const tocLinks = $$('.a7s-docs-toc a[href^="#"]')
  if (tocLinks.length && 'IntersectionObserver' in window) {
    const byId = new Map(tocLinks.map(a => [a.getAttribute('href').slice(1), a]))
    const setActive = (id) => {
      for (const a of tocLinks) a.removeAttribute('aria-current')
      byId.get(id)?.setAttribute('aria-current', 'location')
    }
    const io = new IntersectionObserver((entries) => {
      const hit = entries.find(x => x.isIntersecting)
      if (hit) setActive(hit.target.id)
    }, { rootMargin: '-76px 0px -68% 0px' })
    for (const id of byId.keys()) {
      const el = document.getElementById(id)
      if (el) io.observe(el)
    }
  }

  // Lazy ⌘K / Ctrl+K Search Dialog
  const dlg = $('#docsSearchDialog')
  const openBtn = $('#docsSearchBtn')
  const input = $('#docsSearchInput')
  const results = $('#docsSearchResults')
  const countEl = $('#docsSearchCount')
  if (!dlg || !input || !results || !CFG.searchUrl) return

  let indexPromise, items = [], activeIdx = -1, rendered = []
  const loadIndex = () => (indexPromise ||= fetch(CFG.searchUrl).then(r => {
    if (!r.ok) throw new Error('HTTP ' + r.status)
    return r.json()
  }).catch(err => { indexPromise = null; throw err }))

  function el(tag, cls, text) {
    const n = document.createElement(tag)
    if (cls) n.className = cls
    if (text != null) n.textContent = text
    return n
  }

  function renderList(query) {
    const q = query.trim().toLowerCase()
    const terms = q ? q.split(/\s+/).filter(Boolean) : []
    const hits = []
    for (const doc of items) {
      const hay = [doc.title, doc.summary, doc.slug, ...(doc.envVars || []), ...(doc.routes || []), ...(doc.commands || [])].join(' ').toLowerCase()
      if (!terms.length || terms.every(t => hay.includes(t))) {
        hits.push({ href: doc.url, title: doc.title, meta: doc.groupLabel || doc.group, sub: doc.summary, score: terms.length && doc.title.toLowerCase().includes(q) ? 3 : 2 })
      }
      if (terms.length) {
        for (const h of doc.headings || []) {
          const hl = (h.t || '').toLowerCase()
          if (terms.every(t => (hl + ' ' + hay).includes(t)) && terms.some(t => hl.includes(t))) {
            hits.push({ href: `${doc.url}#${h.id}`, title: h.t, meta: doc.title, sub: doc.summary, score: 1 })
          }
        }
      }
    }
    hits.sort((a, b) => b.score - a.score)
    rendered = hits.slice(0, 12)
    activeIdx = rendered.length ? 0 : -1
    results.replaceChildren()
    if (!rendered.length) {
      results.append(el('p', 'a7s-search-empty', L.searchEmpty))
    } else {
      rendered.forEach((item, i) => {
        const a = el('a', 'a7s-search-item' + (i === 0 ? ' is-active' : ''))
        a.href = item.href
        const top = el('div', 'a7s-search-item-top')
        top.append(el('strong', '', item.title), el('span', '', item.meta))
        a.append(top, el('small', '', item.sub))
        results.append(a)
      })
    }
    if (countEl) countEl.textContent = (L.searchCount || '{n}').replace('{n}', String(rendered.length))
  }

  function updateActive(next) {
    const nodes = $$('.a7s-search-item', results)
    if (!nodes.length) return
    activeIdx = (next + nodes.length) % nodes.length
    nodes.forEach((n, i) => n.classList.toggle('is-active', i === activeIdx))
    nodes[activeIdx].scrollIntoView({ block: 'nearest' })
  }

  async function openSearch() {
    if (!dlg.open) dlg.showModal()
    input.focus()
    if (!items.length) {
      try { items = await loadIndex() } catch {
        results.replaceChildren(el('p', 'a7s-search-empty', L.searchError))
        return
      }
    }
    renderList(input.value)
  }

  openBtn?.addEventListener('click', openSearch)
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close() })
  input.addEventListener('input', () => renderList(input.value))
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); dlg.close() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); updateActive(activeIdx + 1) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); updateActive(activeIdx - 1) }
    else if (e.key === 'Enter' && activeIdx >= 0 && rendered[activeIdx]) {
      e.preventDefault(); location.href = rendered[activeIdx].href
    }
  })
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault(); dlg.open ? dlg.close() : openSearch()
    }
  })
})()
