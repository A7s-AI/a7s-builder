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
  if (!dlg || !input || !results || !CFG.searchUrl) return

  let indexPromise, items = [], indexState = 'idle', activeIdx = -1, rendered = []
  const loadIndex = () => (indexPromise ||= fetch(CFG.searchUrl).then((r) => {
    if (!r.ok) throw new Error('HTTP ' + r.status)
    return r.json()
  }).catch((err) => { indexPromise = null; throw err }))

  function el(tag, cls, text) {
    const n = document.createElement(tag)
    if (cls) n.className = cls
    if (text != null) n.textContent = text
    return n
  }

  const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC')
  let STOP = new Set()
  let SYN_MAP = Object.create(null)
  let SYN_KEYS = []
  function initLexicon(lex) {
    STOP = new Set(fold(lex?.stop || '').split(/\s+/).filter(Boolean))
    SYN_MAP = Object.create(null)
    for (const row of lex?.syn || []) {
      const grp = row.split('|').map(fold).filter(Boolean)
      for (const w of grp) {
        const s = (SYN_MAP[w] ||= new Set())
        for (const peer of grp) s.add(peer)
      }
    }
    SYN_KEYS = Object.keys(SYN_MAP).filter((k) => k.length >= 2).sort((a, b) => b.length - a.length)
  }
  const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff]/
  const HAN_ONE_RE = /^[\u3400-\u9fff]$/
  const SEG = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(CFG.lang || 'zh', { granularity: 'word' }) : null
  const CODE_TOK_RE = /[a-z0-9/._-]*_[a-z0-9_]+|\/[a-z0-9/_-]+|[a-z0-9]+(?:[._-][a-z0-9]+)+/gi
  const isCodeTerm = (t) => t.includes('_') || t.startsWith('/')

  function stem(w) {
    if (w.length < 5 || !/^[a-z]+$/.test(w)) return w
    if (w.endsWith('ies')) return w.slice(0, -3) + 'y'
    if (w.endsWith('ing') && w.length >= 6) return w.slice(0, -3)
    if (w.endsWith('ed') && w.length >= 5) return w.slice(0, -2)
    if (w.endsWith('es') && w.length >= 5 && /(?:sh|ch|x|z|s)es$/.test(w)) return w.slice(0, -2)
    if (w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1)
    return w
  }

  function editDist1(a, b) {
    const la = a.length, lb = b.length
    if (Math.abs(la - lb) > 1) return false
    if (la === lb) {
      let d = 0
      for (let i = 0; i < la; i++) {
        if (a[i] === b[i]) continue
        if (i + 1 < la && a[i] === b[i + 1] && a[i + 1] === b[i]) { d++; i++; continue }
        if (++d > 1) return false
      }
      return d === 1
    }
    const [sh, lo] = la < lb ? [a, b] : [b, a]
    let i = 0, j = 0, diff = 0
    while (i < sh.length && j < lo.length) {
      if (sh[i] === lo[j]) { i++; j++ }
      else { if (++diff > 1) return false; j++ }
    }
    return true
  }

  const ASCII_PHRASE_RE = /^[a-z0-9][a-z0-9 /.-]*$/

  const addAll = (set, iter) => { if (iter) for (const x of iter) set.add(x) }
  function tokenize(raw) {
    const q = fold(raw.trim())
    if (!q) return []
    const out = []
    let masked = q.replace(CODE_TOK_RE, (m) => (out.push(m), ' '))
    for (const k of SYN_KEYS) {
      if (!masked.includes(k)) continue
      if (ASCII_PHRASE_RE.test(k)) {
        const re = new RegExp(`(?<![a-z0-9])${escRe(k)}(?![a-z0-9])`, 'g')
        if (re.test(masked)) { out.push(k); masked = masked.replace(re, ' ') }
      } else {
        out.push(k)
        masked = masked.split(k).join(' ')
      }
    }
    if (SEG && CJK_RE.test(masked)) {
      const segs = []
      for (const s of SEG.segment(masked)) if (s.isWordLike) { const w = s.segment.trim(); if (w) segs.push(w) }
      for (let i = 0; i < segs.length; i++) {
        if (i + 1 < segs.length && segs[i].length === 1 && segs[i + 1].length === 1 && SYN_MAP[segs[i] + segs[i + 1]]) {
          out.push(segs[i] + segs[i + 1])
          i++
        } else out.push(segs[i])
      }
    } else {
      for (const w of masked.split(/[\s,;:!?()[\]{}"'“”‘’/\\]+/)) if (w) out.push(w)
    }
    const filtered = out.filter((w) => !STOP.has(w) && !STOP.has(stem(w)))
    const base = [...new Set(filtered.length ? filtered : out)]
    return base.some((w) => w.length >= 2 || !HAN_ONE_RE.test(w)) ? base.filter((w) => !HAN_ONE_RE.test(w)) : base
  }

  function expand(term) {
    const set = new Set([term]), st = stem(term)
    if (st !== term) set.add(st)
    addAll(set, SYN_MAP[term])
    addAll(set, SYN_MAP[st])
    if (term.length >= 2 && !isCodeTerm(term)) {
      const ascii5 = /^[a-z]{5,}$/.test(term)
      for (const k in SYN_MAP) {
        if ((k.length >= 2 && term !== k && term.includes(k)) || (ascii5 && /^[a-z]{5,}$/.test(k) && editDist1(term, k))) {
          addAll(set, SYN_MAP[k])
        }
      }
    }
    return [...set]
  }

  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const ASCII_RE = /^[a-z0-9][a-z0-9-]*$/
  const hasTerm = (hay, w) => hay.includes(w) && (!ASCII_RE.test(w) || new RegExp(`(?<![a-z0-9])${escRe(w)}`).test(hay))
  const hasExactCode = (hay, c) => new RegExp(`(?<![a-z0-9_])${escRe(c)}(?![a-z0-9_])`).test(hay)
  function matchScore(g, hay, words) {
    if (g.isCode) return hasExactCode(hay, g.t) ? 3 : 0
    if (hasTerm(hay, g.t)) return 2
    for (const c of g.cands) if (hasTerm(hay, c)) return 1
    if (g.fuzzy && words) for (const w of words) if (editDist1(g.t, w)) return 1
    return 0
  }

  function makeSnippet(text, terms) {
    const src = String(text || '').trim()
    if (!src) return ''
    const low = fold(src)
    let pos = -1
    for (const t of terms) {
      const idx = low.indexOf(t)
      if (idx >= 0 && (pos < 0 || idx < pos)) pos = idx
    }
    if (pos < 0) return src.length > 120 ? src.slice(0, 118) + '…' : src
    const start = Math.max(0, pos - 36), end = Math.min(src.length, start + 124)
    return (start > 0 ? '…' : '') + src.slice(start, end).trim() + (end < src.length ? '…' : '')
  }

  function appendHighlighted(parent, text, needles) {
    const src = String(text || '')
    const uniq = [...new Set(needles.filter((n) => n && n.length >= 2))].sort((a, b) => b.length - a.length)
    if (!uniq.length || !src) { parent.textContent = src; return }
    const re = new RegExp('(' + uniq.map(escRe).join('|') + ')', 'gi')
    let last = 0, m
    while ((m = re.exec(src)) !== null) {
      if (m.index > last) parent.append(txt(src.slice(last, m.index)))
      parent.append(el('mark', '', m[0]))
      last = m.index + m[0].length
      if (!m[0].length) re.lastIndex++
    }
    if (last < src.length) parent.append(txt(src.slice(last)))
  }

  function prepItems(list) {
    initLexicon(list[0]?.lex)
    for (const doc of list) {
      doc._t = fold(doc.title)
      doc._i = fold((doc.summary || '') + ' ' + (doc.intro || ''))
      doc._r = fold((doc.routes || []).join(' '))
      doc._m = fold([doc.slug, doc.groupLabel, ...(doc.envVars || []), doc._r, ...(doc.commands || [])].join(' '))
      doc._a = doc._t + ' ' + doc._i + ' ' + doc._m
      doc._w = [...new Set((doc._t + ' ' + doc._i).match(/[a-z]{5,}/g) || [])]
      for (const h of doc.headings || []) {
        h._t = fold(h.t)
        h._b = fold(h.b)
        h._w = [...new Set((h._t + ' ' + h._b).match(/[a-z]{5,}/g) || [])]
      }
    }
    return list
  }

  function syncActiveA11y() {
    const nodes = $$('[role="option"]', results)
    nodes.forEach((n, i) => {
      const on = i === activeIdx
      n.classList.toggle('is-active', on)
      n.setAttribute('aria-selected', String(on))
    })
    if (activeIdx >= 0 && nodes[activeIdx]) {
      input.setAttribute('aria-activedescendant', nodes[activeIdx].id)
      nodes[activeIdx].scrollIntoView({ block: 'nearest' })
    } else {
      input.removeAttribute('aria-activedescendant')
    }
  }

  function navigateResult(href) {
    if (!href) return
    if (dlg.open) dlg.close()
    const target = new URL(href, location.href)
    if (target.origin === location.origin && target.pathname === location.pathname && target.hash) {
      const id = decodeURIComponent(target.hash.slice(1))
      if (location.hash === target.hash) {
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      } else {
        location.hash = target.hash
      }
      return
    }
    location.href = href
  }

  const clearActive = () => {
    rendered = []
    activeIdx = -1
    input.removeAttribute('aria-activedescendant')
  }

  function renderEmptyState(rawQuery) {
    const wrap = el('div', 'a7s-search-empty-wrap')
    const p = el('p', 'a7s-search-empty')
    const msg = (L.searchEmpty || 'No results for "{q}".').replace('{q}', rawQuery.trim())
    const startUrl = 'https://builder.a7s.ai/start.md'
    const idx = msg.indexOf(startUrl)
    if (idx >= 0) {
      p.append(txt(msg.slice(0, idx)))
      const a = el('a', '', 'start.md')
      a.href = '/start.md'
      p.append(a, txt(msg.slice(idx + startUrl.length)))
    } else p.textContent = msg
    wrap.append(p)
    const popDocs = ['getting-started', 'commerce', 'themes-design-md'].map((s) => items.find((d) => d.slug === s)).filter(Boolean)
    if (popDocs.length) {
      const list = el('div', 'a7s-search-popular')
      for (const doc of popDocs) {
        const a = el('a', 'a7s-search-item')
        a.href = doc.url
        const top = el('div', 'a7s-search-item-top')
        top.append(el('strong', '', doc.title), el('span', '', doc.groupLabel || doc.group))
        a.append(top, el('small', '', doc.summary))
        list.append(a)
      }
      wrap.append(list)
    }
    clearActive()
    results.append(wrap)
  }

  function renderList(query) {
    if (indexState === 'loading') {
      results.replaceChildren(el('p', 'a7s-search-empty', L.searchLoading || 'Loading…'))
      if (countEl) countEl.textContent = ''
      clearActive()
      return
    }
    if (indexState === 'error') {
      results.replaceChildren(el('p', 'a7s-search-empty', L.searchError))
      return
    }
    const raw = query.trim(), q = fold(raw), terms = tokenize(raw)
    const termGroups = terms.map((t) => ({ t, isCode: isCodeTerm(t), fuzzy: /^[a-z]{5,}$/.test(t), cands: expand(t) }))
    const allNeedles = termGroups.flatMap((g) => g.cands)
    const hits = []

    if (!terms.length) {
      for (const doc of items) {
        hits.push({ slug: doc.slug, href: doc.url, title: doc.title, meta: doc.groupLabel || doc.group, sub: doc.summary, score: 1, missed: 0, codeHits: 0 })
      }
    } else {
      const DEPLOY_SEC = /上线到你的|go live|本番公開|계정에 배포|live schalten|mettre en ligne|publicar en tu cuenta|colocar no ar/i
      const isDeployQ = termGroups.some((g) => g.cands.includes('go live')) && !/检查|check|门禁|gate|报错|fail|error|打不开|down|troubleshoot/i.test(q)
      const hasCodeQ = termGroups.some((g) => g.isCode)
      for (const doc of items) {
        const docTitleHits = termGroups.filter((g) => matchScore(g, doc._t + ' ' + doc.slug, doc._w)).length
        const routeHit = termGroups.some((g) => g.cands.some((c) => c.startsWith('/') && doc._r.includes(c)))

        let docMissed = 0, docHit = 0, docCode = 0, docScore = 0
        for (const g of termGroups) {
          const tm = matchScore(g, doc._t, doc._w)
          const bm = matchScore(g, doc._i, doc._w)
          const mm = matchScore(g, doc._m)
          if (!tm && !bm && !mm) { docMissed++; continue }
          docHit++
          if (g.isCode && (tm === 3 || bm === 3 || mm === 3)) { docCode++; docScore += 45 }
          else docScore += tm ? 6 + (tm > 1 ? 2 : 0) : bm ? 2 + (bm > 1 ? 1 : 0) : 1
        }
        if (docHit > 0) {
          if (doc._t.includes(q)) docScore += 4
          if (docTitleHits === termGroups.length) docScore += 4
          if (routeHit) docScore += 6
          hits.push({
            slug: doc.slug, href: doc.url, title: doc.title, meta: doc.groupLabel || doc.group,
            sub: makeSnippet(doc.intro || doc.summary, allNeedles),
            score: docScore, missed: docMissed, codeHits: docCode,
          })
        }

        for (const h of doc.headings || []) {
          let missed = 0, secHit = 0, codeHits = 0, score = 0
          for (const g of termGroups) {
            const tm = matchScore(g, h._t, h._w)
            const bm = matchScore(g, h._b, h._w)
            const mm = matchScore(g, doc._a)
            if (!tm && !bm && !mm) { missed++; continue }
            if (tm || bm) secHit++
            if (g.isCode && (tm === 3 || bm === 3)) { codeHits++; score += 60 }
            else score += tm ? 6 + (tm > 1 ? 2 : 0) : bm ? 2.5 + (bm > 1 ? 1.5 : 0) : 0.8
          }
          if (!secHit) continue
          if (h._t.includes(q)) score += 5
          if (docTitleHits > 0) score += docTitleHits * 1.5
          if (routeHit) score += 4
          if (isDeployQ && DEPLOY_SEC.test(h.t || '')) score += 9
          if (hasCodeQ && codeHits > 0) score += 10
          score += 0.5
          hits.push({
            slug: doc.slug, href: `${doc.url}#${h.id}`, title: h.t, meta: doc.title,
            sub: makeSnippet(h.b || doc.summary, allNeedles),
            score, missed, codeHits,
          })
        }
      }
      hits.sort((a, b) => (b.codeHits - a.codeHits) || (a.missed - b.missed) || (b.score - a.score))
    }

    const perDoc = Object.create(null)
    rendered = []
    for (const h of hits) {
      const n = perDoc[h.slug] || 0
      if (terms.length && n >= 3) continue
      perDoc[h.slug] = n + 1
      rendered.push(h)
      if (rendered.length >= 12) break
    }
    activeIdx = rendered.length ? 0 : -1
    results.replaceChildren()
    if (!rendered.length) {
      if (countEl) countEl.textContent = (L.searchCount || '{n}').replace('{n}', '0')
      renderEmptyState(raw)
      return
    }
    rendered.forEach((item, i) => {
      const a = el('a', 'a7s-search-item')
      a.id = `docs-search-opt-${i}`
      a.setAttribute('role', 'option')
      a.href = item.href
      const top = el('div', 'a7s-search-item-top')
      const strong = el('strong')
      appendHighlighted(strong, item.title, allNeedles)
      top.append(strong, el('span', '', item.meta))
      const small = el('small')
      appendHighlighted(small, item.sub, allNeedles)
      a.append(top, small)
      results.append(a)
    })
    syncActiveA11y()
    if (countEl) countEl.textContent = (L.searchCount || '{n}').replace('{n}', String(rendered.length))
  }

  function updateActive(next) {
    if (!rendered.length) return
    activeIdx = (next + rendered.length) % rendered.length
    syncActiveA11y()
  }

  async function openSearch() {
    if (!dlg.open) dlg.showModal()
    input.focus()
    if (indexState === 'idle' || indexState === 'error') {
      indexState = 'loading'
      renderList(input.value)
      try {
        items = prepItems(await loadIndex())
        indexState = 'ready'
      } catch {
        indexState = 'error'
      }
    }
    renderList(input.value)
  }

  on(openBtn, 'click', openSearch)
  on($('#docsSearchClose'), 'click', () => dlg.close())
  on(dlg, 'click', (e) => { if (e.target === dlg) dlg.close() })
  on(results, 'click', (e) => {
    if (!plainClick(e)) return
    const a = e.target.closest?.('a.a7s-search-item')
    if (!a) return
    e.preventDefault()
    navigateResult(a.getAttribute('href'))
  })
  on(input, 'input', () => renderList(input.value))
  on(input, 'keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return
    if (e.key === 'Escape') { e.preventDefault(); dlg.close() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); updateActive(activeIdx + 1) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); updateActive(activeIdx - 1) }
    else if (e.key === 'Enter' && activeIdx >= 0 && rendered[activeIdx]) {
      e.preventDefault()
      navigateResult(rendered[activeIdx].href)
    }
  })
  on(document, 'keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault()
      dlg.open ? dlg.close() : openSearch()
    }
  })
})()
