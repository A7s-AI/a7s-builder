// Lazy-loaded docs full-text search engine. Vanilla JS, CSP script-src 'self', zero innerHTML.
(() => {
  window.__a7sDocsSearchInit = ({ CFG, L, dlg, input, results, countEl }) => {
    const $$ = (s, r = document) => Array.from(r.querySelectorAll(s))
    const txt = (s) => document.createTextNode(s)
    const on = (t, ev, fn) => t?.addEventListener(ev, fn)
    const plainClick = (e) => !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0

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
    const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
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
        const active = i === activeIdx
        n.classList.toggle('is-active', active)
        n.setAttribute('aria-selected', String(active))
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
      if (indexState === 'error') return // docs.js keeps the message and its retry button in place.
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

    async function open() {
      if (!dlg.open) return // Closed while the engine was still loading.
      if (indexState === 'idle' || indexState === 'error') {
        indexState = 'loading'
        renderList(input.value)
        try {
          items = prepItems(await loadIndex())
          indexState = 'ready'
        } catch (err) {
          indexState = 'error'
          throw err
        }
      }
      renderList(input.value)
    }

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

    return { open }
  }
})()
