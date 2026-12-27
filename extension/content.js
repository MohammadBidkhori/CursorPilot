(() => {
  if (window.__CURSOR_PILOT_LOADED__) return;
  window.__CURSOR_PILOT_LOADED__ = true;

  const INTERACTIVE_SELECTOR = [
    'a[href]',
    'button',
    'input:not([type="hidden"])',
    'textarea',
    'select',
    '[role="button"]',
    '[role="link"]',
    '[role="textbox"]',
    '[role="searchbox"]',
    '[role="combobox"]',
    '[role="checkbox"]',
    '[role="radio"]',
    '[role="tab"]',
    '[role="menuitem"]',
    '[contenteditable="true"]',
    '[contenteditable=""]',
    '[contenteditable="plaintext-only"]',
    'summary',
    '[tabindex="0"]',
    '[onclick]',
  ].join(',');

  const MAX_ELEMENTS = 90;
  const MAX_TEXT_EXCERPT = 900;

  let elementMap = new Map();
  let elementMetaMap = new Map();
  const nodeToId = new WeakMap();
  let globalNextId = 1;
  let lastSnapshot = null;

  function getStableElementId(el) {
    let id = nodeToId.get(el);
    if (!id) {
      id = globalNextId++;
      nodeToId.set(el, id);
    }
    return id;
  }
  let badgesVisible = false;
  let agentActive = false;
  let showCursor = true;
  let cursorPos = { x: Math.round(window.innerWidth * 0.5), y: Math.round(window.innerHeight * 0.35) };
  let animRaf = null;

  // --- Shadow DOM Overlay ---
  const host = document.createElement('div');
  host.id = '__cursor_pilot_overlay__';
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;border:0;margin:0;padding:0;';
  const shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = `
    :host {
      all: initial;
    }
    .cp-root {
      position: fixed;
      inset: 0;
      pointer-events: none;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Tahoma, sans-serif;
    }
    .cp-glow {
      position: fixed;
      inset: 0;
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.25s ease;
      box-shadow: inset 0 0 0 3px rgba(217, 119, 87, 0.72), inset 0 0 28px rgba(217, 119, 87, 0.24);
    }
    .cp-glow.active {
      opacity: 1;
      animation: cpPulse 2.4s ease-in-out infinite;
    }
    @keyframes cpPulse {
      0%, 100% { box-shadow: inset 0 0 0 3px rgba(217, 119, 87, 0.65), inset 0 0 22px rgba(217, 119, 87, 0.18); }
      50% { box-shadow: inset 0 0 0 3px rgba(217, 119, 87, 0.95), inset 0 0 36px rgba(217, 119, 87, 0.32); }
    }
    .cp-highlight {
      position: fixed;
      border: 2px solid #d97757;
      background: rgba(217, 119, 87, 0.12);
      border-radius: 6px;
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.18s ease, transform 0.18s ease;
      box-shadow: 0 0 0 3px rgba(217, 119, 87, 0.2);
    }
    .cp-highlight.visible {
      opacity: 1;
    }
    .cp-cursor {
      position: fixed;
      top: 0;
      left: 0;
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.2s ease;
      transform: translate3d(-100px, -100px, 0);
      will-change: transform;
      filter: drop-shadow(0 0 10px rgba(217, 119, 87, 0.72)) drop-shadow(0 4px 10px rgba(0, 0, 0, 0.45));
    }
    .cp-cursor.visible {
      opacity: 1;
    }
    .cp-cursor.thinking svg {
      animation: cpCursorBreathe 1.4s ease-in-out infinite;
    }
    .cp-cursor.clicking svg {
      transform: scale(0.82);
    }
    @keyframes cpCursorBreathe {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.08); }
    }
    .cp-cursor svg {
      display: block;
      width: 30px;
      height: 30px;
      margin-left: -5px;
      margin-top: -3px;
      transform-origin: 5px 3px;
      transition: transform 0.12s ease;
    }
    .cp-trail {
      position: fixed;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: rgba(217, 119, 87, 0.55);
      transform: translate(-50%, -50%) scale(1);
      pointer-events: none;
      animation: cpTrailFade 0.45s ease-out forwards;
    }
    @keyframes cpTrailFade {
      0% { opacity: 0.7; transform: translate(-50%, -50%) scale(1); }
      100% { opacity: 0; transform: translate(-50%, -50%) scale(0.25); }
    }
    .cp-cursor-label {
      position: absolute;
      left: 18px;
      top: 16px;
      background: rgba(38, 38, 36, 0.94);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
      color: #eceae4;
      border: 1px solid rgba(255, 255, 255, 0.14);
      font-size: 11.5px;
      font-weight: 500;
      line-height: 1.4;
      padding: 4px 10px;
      border-radius: 999px;
      white-space: nowrap;
      max-width: 230px;
      overflow: hidden;
      text-overflow: ellipsis;
      unicode-bidi: plaintext;
      box-shadow: 0 8px 22px rgba(0, 0, 0, 0.38);
    }
    .cp-ripple {
      position: fixed;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      border: 2.5px solid #d97757;
      background: rgba(217, 119, 87, 0.28);
      transform: translate(-50%, -50%) scale(0.4);
      pointer-events: none;
      animation: cpRipple 0.52s ease-out forwards;
    }
    @keyframes cpRipple {
      0% { transform: translate(-50%, -50%) scale(0.4); opacity: 1; }
      100% { transform: translate(-50%, -50%) scale(3.4); opacity: 0; }
    }
    .cp-pill {
      position: fixed;
      bottom: 18px;
      left: 50%;
      transform: translateX(-50%) translateY(16px);
      display: flex;
      align-items: center;
      gap: 10px;
      background: rgba(38, 38, 36, 0.92);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      color: #eceae4;
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 999px;
      padding: 7px 10px 7px 14px;
      font-size: 12px;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.42);
      pointer-events: auto;
      opacity: 0;
      transition: opacity 0.22s ease, transform 0.22s ease;
    }
    .cp-pill.active {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
    }
    .cp-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #d97757;
      box-shadow: 0 0 8px rgba(217, 119, 87, 0.8);
      flex-shrink: 0;
    }
    .cp-pill-text {
      max-width: 260px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      unicode-bidi: plaintext;
    }
    .cp-stop-btn {
      background: #d97757;
      color: #fff;
      border: none;
      border-radius: 999px;
      padding: 4px 10px;
      font-size: 11px;
      font-weight: 700;
      cursor: pointer;
    }
    .cp-stop-btn:hover {
      background: #c46243;
    }
    .cp-badges {
      position: fixed;
      inset: 0;
      pointer-events: none;
    }
    .cp-badge {
      position: fixed;
      background: #141312;
      color: #fff7ed;
      border: 1.5px solid #d97757;
      font-size: 11px;
      font-weight: 800;
      line-height: 1;
      padding: 2.5px 5px;
      border-radius: 5px;
      transform: translate(-25%, -75%);
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.6);
    }
  `;

  const root = document.createElement('div');
  root.className = 'cp-root';

  const glowEl = document.createElement('div');
  glowEl.className = 'cp-glow';

  const badgesLayer = document.createElement('div');
  badgesLayer.className = 'cp-badges';

  const highlightEl = document.createElement('div');
  highlightEl.className = 'cp-highlight';

  const cursorEl = document.createElement('div');
  cursorEl.className = 'cp-cursor';
  cursorEl.innerHTML = `
    <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M4 2.5L20 11.2L12.6 13.1L9.5 20.5L4 2.5Z" fill="#d97757" stroke="#fff7ed" stroke-width="1.6" stroke-linejoin="round"/>
    </svg>
    <div class="cp-cursor-label" dir="auto">CursorPilot</div>
  `;
  const cursorLabelEl = cursorEl.querySelector('.cp-cursor-label');

  const pillEl = document.createElement('div');
  pillEl.className = 'cp-pill';
  pillEl.innerHTML = `
    <span class="cp-dot"></span>
    <span class="cp-pill-text" dir="auto">CursorPilot active</span>
    <button class="cp-stop-btn" type="button">Stop</button>
  `;
  const pillTextEl = pillEl.querySelector('.cp-pill-text');
  const stopBtnEl = pillEl.querySelector('.cp-stop-btn');

  stopBtnEl.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      chrome.runtime.sendMessage({ type: 'STOP_AGENT' });
    } catch (_) {
      // Ignore if extension context invalidated
    }
    setAgentVisualState(false);
  });

  root.appendChild(glowEl);
  root.appendChild(badgesLayer);
  root.appendChild(highlightEl);
  root.appendChild(cursorEl);
  root.appendChild(pillEl);
  shadow.appendChild(style);
  shadow.appendChild(root);

  function ensureHostMounted() {
    if (!host.isConnected) {
      (document.documentElement || document.body).appendChild(host);
    }
  }
  ensureHostMounted();

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function setCursorLabel(text) {
    if (!cursorLabelEl) return;
    const clean = String(text || 'CursorPilot').trim();
    cursorLabelEl.textContent = clean.slice(0, 48);
    if (pillTextEl && agentActive) {
      pillTextEl.textContent = clean.slice(0, 64);
    }
  }

  function setAgentVisualState(active, label) {
    ensureHostMounted();
    agentActive = Boolean(active);
    glowEl.classList.toggle('active', agentActive);
    pillEl.classList.toggle('active', agentActive);
    cursorEl.classList.toggle('thinking', agentActive);
    if (active) {
      if (label) setCursorLabel(label);
      if (showCursor) {
        cursorEl.classList.add('visible');
        cursorEl.style.transform = `translate3d(${cursorPos.x}px, ${cursorPos.y}px, 0)`;
      }
    } else {
      cursorEl.classList.remove('visible');
      cursorEl.classList.remove('thinking');
      highlightEl.classList.remove('visible');
    }
  }

  function spawnTrailDot(x, y) {
    if (!showCursor) return;
    ensureHostMounted();
    const d = document.createElement('div');
    d.className = 'cp-trail';
    d.style.left = `${x}px`;
    d.style.top = `${y}px`;
    root.appendChild(d);
    setTimeout(() => d.remove(), 460);
  }

  function pulseCursorClick() {
    if (!showCursor) return;
    cursorEl.classList.add('clicking');
    setTimeout(() => cursorEl.classList.remove('clicking'), 170);
  }

  function moveCursorTo(targetX, targetY, label = '', duration = 560) {
    ensureHostMounted();
    if (label) setCursorLabel(label);
    if (!showCursor) {
      cursorPos = { x: targetX, y: targetY };
      return Promise.resolve();
    }

    cursorEl.classList.add('visible');
    if (animRaf) cancelAnimationFrame(animRaf);

    const startX = cursorPos.x;
    const startY = cursorPos.y;
    const clampedX = Math.max(4, Math.min(window.innerWidth - 8, targetX));
    const clampedY = Math.max(4, Math.min(window.innerHeight - 8, targetY));

    // Quadratic Bézier control point for natural human-like curve
    const dx = clampedX - startX;
    const dy = clampedY - startY;
    const dist = Math.hypot(dx, dy);
    const arc = Math.min(90, Math.max(18, dist * 0.22));
    const nx = dist > 1 ? -dy / dist : 0;
    const ny = dist > 1 ? dx / dist : 0;
    const ctrlX = (startX + clampedX) * 0.5 + nx * arc;
    const ctrlY = (startY + clampedY) * 0.5 + ny * arc;

    const startTime = performance.now();
    let lastTrailStep = 0;

    return new Promise((resolve) => {
      function tick(now) {
        const t = Math.min(1, (now - startTime) / duration);
        // Smooth cubic ease-in-out
        const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        const inv = 1 - e;
        const cx = inv * inv * startX + 2 * inv * e * ctrlX + e * e * clampedX;
        const cy = inv * inv * startY + 2 * inv * e * ctrlY + e * e * clampedY;
        cursorEl.style.transform = `translate3d(${cx}px, ${cy}px, 0)`;
        cursorPos = { x: cx, y: cy };

        const stepIdx = Math.floor(t * 6);
        if (stepIdx > lastTrailStep && t < 0.96) {
          lastTrailStep = stepIdx;
          spawnTrailDot(cx + 4, cy + 4);
        }

        if (t < 1) {
          animRaf = requestAnimationFrame(tick);
        } else {
          animRaf = null;
          resolve();
        }
      }
      animRaf = requestAnimationFrame(tick);
    });
  }

  function highlightRect(rect) {
    if (!rect || !showCursor) return;
    ensureHostMounted();
    const pad = 4;
    highlightEl.style.left = `${Math.max(0, rect.left - pad)}px`;
    highlightEl.style.top = `${Math.max(0, rect.top - pad)}px`;
    highlightEl.style.width = `${Math.max(8, rect.width + pad * 2)}px`;
    highlightEl.style.height = `${Math.max(8, rect.height + pad * 2)}px`;
    highlightEl.classList.add('visible');
  }

  function hideHighlightSoon(delay = 650) {
    setTimeout(() => {
      highlightEl.classList.remove('visible');
    }, delay);
  }

  function spawnRipple(x, y) {
    if (!showCursor) return;
    ensureHostMounted();
    const r = document.createElement('div');
    r.className = 'cp-ripple';
    r.style.left = `${x}px`;
    r.style.top = `${y}px`;
    root.appendChild(r);
    setTimeout(() => r.remove(), 550);
  }

  function clearBadges() {
    badgesLayer.innerHTML = '';
  }

  function renderBadges(snapshot) {
    clearBadges();
    if (!badgesVisible || !snapshot?.elements) return;
    ensureHostMounted();
    for (const item of snapshot.elements) {
      const el = elementMap.get(item.id);
      if (!el || !el.isConnected) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.bottom < 0 || rect.top > window.innerHeight || rect.right < 0 || rect.left > window.innerWidth) continue;
      const b = document.createElement('div');
      b.className = 'cp-badge';
      b.textContent = String(item.id);
      b.style.left = `${Math.max(6, Math.min(window.innerWidth - 20, rect.left))}px`;
      b.style.top = `${Math.max(10, Math.min(window.innerHeight - 10, rect.top))}px`;
      badgesLayer.appendChild(b);
    }
  }

  // --- Low-Token DOM Analyzer ---
  function isElementVisible(el) {
    if (!el || el === host || host.contains(el)) return false;
    if (el.getAttribute('aria-hidden') === 'true') return false;
    const styleObj = window.getComputedStyle(el);
    if (styleObj.display === 'none' || styleObj.visibility === 'hidden' || Number(styleObj.opacity) === 0) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width >= 4 && rect.height >= 4;
  }

  function cleanText(str, maxLen = 60) {
    if (!str) return '';
    const s = String(str).replace(/\s+/g, ' ').trim();
    return s.length > maxLen ? s.slice(0, maxLen - 1) + '…' : s;
  }

  function getAccessibleLabel(el) {
    const aria = el.getAttribute('aria-label');
    if (aria) return cleanText(aria, 60);

    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const labelText = labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.innerText || '')
        .join(' ')
        .trim();
      if (labelText) return cleanText(labelText, 60);
    }

    if (el.id) {
      const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (lbl?.innerText) return cleanText(lbl.innerText, 60);
    }

    const title = el.getAttribute('title');
    if (title) return cleanText(title, 60);

    const alt = el.getAttribute('alt');
    if (alt) return cleanText(alt, 60);

    const txt = (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')
      ? ''
      : (el.innerText || el.textContent || '');
    if (txt && txt.trim()) return cleanText(txt, 60);

    if (el.tagName === 'INPUT' && (el.type === 'submit' || el.type === 'button') && el.value) {
      return cleanText(el.value, 60);
    }

    return '';
  }

  function extractShortHref(el) {
    const raw = el.getAttribute('href');
    if (!raw || raw.startsWith('javascript:')) return '';
    try {
      const u = new URL(raw, location.href);
      if (u.origin === location.origin) {
        return cleanText(u.pathname + u.search, 45);
      }
      return cleanText(u.hostname + u.pathname, 45);
    } catch (_) {
      return cleanText(raw, 45);
    }
  }

  function tokenizeGoal(goal) {
    if (!goal || typeof goal !== 'string') return [];
    return goal
      .toLowerCase()
      .split(/[\s,.;:!?()[\]{}"'\/\\|]+/)
      .map((w) => w.trim())
      .filter((w) => w.length >= 2)
      .slice(0, 12);
  }

  function extractReadableExcerpt() {
    const mainRoot = document.querySelector('main, article, [role="main"]') || document.body;
    if (!mainRoot) return '';

    const skipTags = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'TEMPLATE']);
    const vh = window.innerHeight;
    const parts = [];
    let len = 0;

    try {
      const walker = document.createTreeWalker(mainRoot, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode()) && len < MAX_TEXT_EXCERPT) {
        const txt = node.nodeValue ? node.nodeValue.replace(/\s+/g, ' ').trim() : '';
        if (txt.length < 2) continue;
        const parent = node.parentElement;
        if (!parent || parent === host || host.contains(parent)) continue;
        if (skipTags.has(parent.tagName)) continue;
        const rect = parent.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0 || rect.bottom < 0 || rect.top > vh) continue;
        const cs = window.getComputedStyle(parent);
        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
        parts.push(txt);
        len += txt.length + 1;
      }
    } catch (_) {
      // Fall back to clone-based excerpt below
    }

    const viewportText = cleanText(parts.join(' '), MAX_TEXT_EXCERPT);
    if (viewportText.length >= 40) return viewportText;

    const clone = mainRoot.cloneNode(true);
    if (clone && typeof clone.querySelectorAll === 'function') {
      clone.querySelectorAll('script, style, noscript, svg, template').forEach((n) => n.remove());
      if (mainRoot === document.body) {
        clone.querySelectorAll('nav, footer').forEach((n) => n.remove());
      }
    }
    return cleanText(clone.innerText || clone.textContent || '', MAX_TEXT_EXCERPT);
  }

  function extractPageSnapshot(options = {}) {
    elementMap = new Map();
    elementMetaMap = new Map();
    const goalTokens = tokenizeGoal(options.goal || '');
    const candidates = Array.from(document.querySelectorAll(INTERACTIVE_SELECTOR));
    const vh = window.innerHeight;
    const vw = window.innerWidth;

    const scored = [];
    const seen = new Set();

    for (const el of candidates) {
      if (seen.has(el)) continue;
      seen.add(el);
      if (!isElementVisible(el)) continue;
      const rect = el.getBoundingClientRect();
      // Skip elements extremely far off-screen horizontally
      if (rect.right < -200 || rect.left > vw + 200) continue;
      // Skip giant wrapper containers that only have tabindex="0"
      if (el.tagName !== 'BODY' && el.getAttribute('tabindex') === '0' &&
          !el.matches('a,button,input,textarea,select,[role],[contenteditable]') &&
          rect.width > vw * 0.92 && rect.height > vh * 0.85) {
        continue;
      }

      const inViewport = rect.bottom >= 0 && rect.top <= vh && rect.right >= 0 && rect.left <= vw;
      const distance = inViewport
        ? 0
        : Math.min(Math.abs(rect.top - vh), Math.abs(rect.bottom));

      // Boost elements whose text/placeholder/name/href match the user's goal
      let relevance = 0;
      if (goalTokens.length > 0) {
        const hay = `${el.getAttribute('aria-label') || ''} ${el.getAttribute('placeholder') || ''} ${el.getAttribute('name') || ''} ${el.innerText || ''} ${el.getAttribute('href') || ''}`.toLowerCase();
        for (const tok of goalTokens) {
          if (hay.includes(tok)) relevance++;
        }
      }

      scored.push({ el, rect, inViewport, distance, relevance });
    }

    // Prioritize goal-relevant elements, then visible viewport elements, then visual top-to-bottom order
    scored.sort((a, b) => {
      if (a.relevance !== b.relevance) return b.relevance - a.relevance;
      if (a.inViewport !== b.inViewport) return a.inViewport ? -1 : 1;
      if (a.distance !== b.distance) return a.distance - b.distance;
      if (Math.abs(a.rect.top - b.rect.top) > 4) return a.rect.top - b.rect.top;
      return a.rect.left - b.rect.left;
    });

    const seenHref = new Set();
    const elements = [];
    for (const item of scored) {
      if (elements.length >= MAX_ELEMENTS) break;
      const { el, rect } = item;
      const tag = el.tagName.toLowerCase();
      const type = (el.getAttribute('type') || '').toLowerCase();
      const role = el.getAttribute('role') || '';
      const text = getAccessibleLabel(el);
      const placeholder = cleanText(el.getAttribute('placeholder') || '', 36);
      const name = cleanText(el.getAttribute('name') || '', 24);
      const href = tag === 'a' ? extractShortHref(el) : '';

      // Deduplicate identical href links with identical/empty labels
      if (tag === 'a' && href) {
        const dupKey = `${href}|${text.toLowerCase()}`;
        if (seenHref.has(dupKey)) continue;
        seenHref.add(dupKey);
      }

      let value = '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') {
        if (type === 'password') {
          value = el.value ? '***' : '';
        } else {
          value = cleanText(el.value || '', 28);
        }
      }

      const stableId = getStableElementId(el);
      const ariaPressed = el.getAttribute('aria-pressed') === 'true';
      const ariaChecked = el.getAttribute('aria-checked') === 'true';
      const ariaSelected = el.getAttribute('aria-selected') === 'true';
      const ariaExpanded = el.getAttribute('aria-expanded') === 'true';

      const entry = {
        id: stableId,
        tag,
        x: Math.round(rect.left + rect.width / 2),
        y: Math.round(rect.top + rect.height / 2),
        inViewport: item.inViewport,
      };
      if (type && type !== tag) entry.type = type;
      if (role && role !== tag) entry.role = role;
      if (text) entry.text = text;
      if (placeholder) entry.placeholder = placeholder;
      if (name) entry.name = name;
      if (value) entry.value = value;
      if (el.checked) entry.checked = true;
      if (ariaPressed || ariaChecked || ariaSelected) entry.pressed = true;
      if (ariaExpanded) entry.expanded = true;
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') entry.disabled = true;
      if (href) entry.href = href;
      if (tag === 'select' && el.options) {
        entry.options = Array.from(el.options)
          .slice(0, 6)
          .map((opt) => cleanText(opt.text || opt.value, 20));
      }

      elementMap.set(stableId, el);
      elementMetaMap.set(stableId, { tag, name, text, placeholder, href });
      elements.push(entry);
    }

    const headings = Array.from(document.querySelectorAll('h1, h2, h3'))
      .filter(isElementVisible)
      .slice(0, 6)
      .map((h) => ({ tag: h.tagName.toLowerCase(), text: cleanText(h.innerText, 55) }))
      .filter((h) => h.text);

    const textExcerpt = extractReadableExcerpt();

    const maxY = Math.max(0, document.documentElement.scrollHeight - vh);
    lastSnapshot = {
      url: location.href,
      title: document.title || '',
      scroll: {
        x: Math.round(window.scrollX),
        y: Math.round(window.scrollY),
        maxY: Math.round(maxY),
        vw,
        vh,
      },
      headings,
      elements,
      textExcerpt,
      elementCount: elements.length,
    };

    if (badgesVisible) {
      renderBadges(lastSnapshot);
    }

    return lastSnapshot;
  }

  // --- Action Executor ---
  function setNativeValue(el, value, inputChunk = null) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'input') {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (setter) setter.call(el, value);
      else el.value = value;
    } else if (tag === 'textarea') {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      if (setter) setter.call(el, value);
      else el.value = value;
    } else if (el.isContentEditable) {
      el.textContent = value;
    } else {
      el.value = value;
    }
    try {
      el.dispatchEvent(new InputEvent('input', {
        bubbles: true,
        composed: true,
        inputType: 'insertText',
        data: inputChunk !== null ? inputChunk : value,
      }));
    } catch (_) {
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  function isEditableElement(el) {
    if (!el || !el.tagName) return false;
    const tag = el.tagName.toLowerCase();
    if (tag === 'textarea') return true;
    if (tag === 'input') {
      const t = (el.getAttribute('type') || 'text').toLowerCase();
      return !['button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'image', 'range', 'color'].includes(t);
    }
    return Boolean(el.isContentEditable);
  }

  function dispatchKey(target, key) {
    const init = { key, code: key, bubbles: true, cancelable: true, composed: true };
    if (key === 'Enter') { init.keyCode = 13; init.which = 13; }
    if (key === 'Escape') { init.keyCode = 27; init.which = 27; }
    if (key === 'Tab') { init.keyCode = 9; init.which = 9; }
    target.dispatchEvent(new KeyboardEvent('keydown', init));
    target.dispatchEvent(new KeyboardEvent('keypress', init));
    target.dispatchEvent(new KeyboardEvent('keyup', init));
  }

  async function resolveElement(id) {
    const numId = Number(id);
    const prevMeta = elementMetaMap.get(numId);
    let el = elementMap.get(numId);

    // If detached by SPA re-render (React/Vue/Next.js), re-match by fingerprint
    if (!el || !el.isConnected) {
      extractPageSnapshot();
      el = elementMap.get(numId);
      if ((!el || !el.isConnected) && prevMeta) {
        for (const [candId, meta] of elementMetaMap.entries()) {
          if (
            meta.tag === prevMeta.tag &&
            meta.name === prevMeta.name &&
            meta.placeholder === prevMeta.placeholder &&
            meta.text === prevMeta.text &&
            meta.href === prevMeta.href
          ) {
            el = elementMap.get(candId);
            if (el && el.isConnected) break;
          }
        }
      }
    }
    if (!el) {
      throw new Error(`Element [${id}] not found on current page.`);
    }

    // Only scroll if the element is outside the comfortable visible viewport
    const initialRect = el.getBoundingClientRect();
    const inComfortZone = (
      initialRect.top >= 48 &&
      initialRect.bottom <= window.innerHeight - 48 &&
      initialRect.left >= 0 &&
      initialRect.right <= window.innerWidth
    );
    if (!inComfortZone) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      let prevTop = initialRect.top;
      let prevLeft = initialRect.left;
      let stableChecks = 0;
      const deadline = performance.now() + 750;
      while (performance.now() < deadline && stableChecks < 2) {
        await sleep(60);
        const r = el.getBoundingClientRect();
        if (Math.abs(r.top - prevTop) < 1 && Math.abs(r.left - prevLeft) < 1) {
          stableChecks++;
        } else {
          stableChecks = 0;
          prevTop = r.top;
          prevLeft = r.left;
        }
      }
    }
    return el;
  }

  function moveCursorToElement(el, label = '', duration = null) {
    ensureHostMounted();
    if (label) setCursorLabel(label);
    const initial = getCenter(el);
    highlightRect(initial.rect);

    if (!showCursor) {
      cursorPos = { x: initial.x, y: initial.y };
      return Promise.resolve(initial);
    }

    cursorEl.classList.add('visible');
    if (animRaf) cancelAnimationFrame(animRaf);

    const startX = cursorPos.x;
    const startY = cursorPos.y;
    const initDist = Math.hypot(initial.x - startX, initial.y - startY);
    const animDuration = duration ?? Math.max(180, Math.min(340, Math.round(initDist * 0.45)));
    const startTime = performance.now();
    let lastTrailStep = 0;

    return new Promise((resolve) => {
      function tick(now) {
        const live = getCenter(el);
        const targetX = Math.max(4, Math.min(window.innerWidth - 8, live.x));
        const targetY = Math.max(4, Math.min(window.innerHeight - 8, live.y));
        highlightRect(live.rect);

        const dx = targetX - startX;
        const dy = targetY - startY;
        const dist = Math.hypot(dx, dy);
        const arc = Math.min(72, Math.max(14, dist * 0.18));
        const nx = dist > 1 ? -dy / dist : 0;
        const ny = dist > 1 ? dx / dist : 0;
        const ctrlX = (startX + targetX) * 0.5 + nx * arc;
        const ctrlY = (startY + targetY) * 0.5 + ny * arc;

        const t = Math.min(1, (now - startTime) / animDuration);
        const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        const inv = 1 - e;
        const cx = inv * inv * startX + 2 * inv * e * ctrlX + e * e * targetX;
        const cy = inv * inv * startY + 2 * inv * e * ctrlY + e * e * targetY;

        cursorEl.style.transform = `translate3d(${cx}px, ${cy}px, 0)`;
        cursorPos = { x: cx, y: cy };

        const stepIdx = Math.floor(t * 6);
        if (stepIdx > lastTrailStep && t < 0.96) {
          lastTrailStep = stepIdx;
          spawnTrailDot(cx, cy);
        }

        if (t < 1) {
          animRaf = requestAnimationFrame(tick);
        } else {
          animRaf = null;
          const settled = getCenter(el);
          const fx = Math.max(4, Math.min(window.innerWidth - 8, settled.x));
          const fy = Math.max(4, Math.min(window.innerHeight - 8, settled.y));
          cursorEl.style.transform = `translate3d(${fx}px, ${fy}px, 0)`;
          cursorPos = { x: fx, y: fy };
          highlightRect(settled.rect);
          resolve({ rect: settled.rect, x: fx, y: fy });
        }
      }
      animRaf = requestAnimationFrame(tick);
    });
  }

  function getCenter(el) {
    const rect = el.getBoundingClientRect();
    return {
      rect,
      x: Math.round(rect.left + rect.width / 2),
      y: Math.round(rect.top + rect.height / 2),
    };
  }

  async function executeAction(actionObj) {
    const action = String(actionObj?.action || '').toLowerCase();
    const label = actionObj?.thought || action;

    switch (action) {
      case 'click': {
        const el = await resolveElement(actionObj.id);
        const { x, y } = await moveCursorToElement(el, label || `Click [${actionObj.id}]`);
        pulseCursorClick();
        spawnRipple(x, y);
        const mouseInit = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y };
        el.dispatchEvent(new PointerEvent('pointerdown', mouseInit));
        el.dispatchEvent(new MouseEvent('mousedown', mouseInit));
        el.focus?.();
        el.dispatchEvent(new PointerEvent('pointerup', mouseInit));
        el.dispatchEvent(new MouseEvent('mouseup', mouseInit));
        el.click?.();
        hideHighlightSoon(420);
        await sleep(110);
        if (!el.isConnected) {
          return { ok: true, note: `Clicked [${actionObj.id}]` };
        }
        const postLabel = getAccessibleLabel(el);
        const isActive = el.checked === true ||
          el.getAttribute('aria-pressed') === 'true' ||
          el.getAttribute('aria-checked') === 'true';
        const stateTag = isActive ? ' (✓)' : '';
        const lblTag = postLabel ? ` "${cleanText(postLabel, 28)}"` : '';
        return { ok: true, note: `Clicked [${actionObj.id}]${lblTag}${stateTag}` };
      }

      case 'type': {
        let el = await resolveElement(actionObj.id);
        let { x, y } = await moveCursorToElement(el, label || `Type in [${actionObj.id}]`);
        pulseCursorClick();
        spawnRipple(x, y);
        el.click?.();
        el.focus?.();

        // Handle SPA search triggers (e.g. Digikala) that open a modal and focus a real <input>
        if (!isEditableElement(el)) {
          await sleep(130);
          const active = document.activeElement;
          if (active && isEditableElement(active)) {
            el = active;
            const moved = await moveCursorToElement(el, label || 'Typing in active input', 220);
            x = moved.x;
            y = moved.y;
          } else {
            hideHighlightSoon(200);
            throw new Error(`Element [${actionObj.id}] is not editable; clicked it to reveal input — check updated page for the real input box.`);
          }
        }

        const shouldClear = actionObj.clear !== false;
        const baseText = shouldClear ? '' : String(el.value ?? el.textContent ?? '');
        const textToType = String(actionObj.text ?? '');

        if (el.isContentEditable) {
          el.focus?.();
          try {
            const sel = window.getSelection();
            if (sel) {
              const range = document.createRange();
              range.selectNodeContents(el);
              if (!shouldClear) range.collapse(false);
              sel.removeAllRanges();
              sel.addRange(range);
            }
            if (shouldClear) {
              document.execCommand?.('delete', false);
            }
            const inserted = textToType ? document.execCommand?.('insertText', false, textToType) : true;
            if (!inserted || (textToType && !(el.textContent || '').includes(textToType.slice(0, 8)))) {
              setNativeValue(el, baseText + textToType, textToType);
            }
          } catch (_) {
            setNativeValue(el, baseText + textToType, textToType);
          }
          el.dispatchEvent(new Event('change', { bubbles: true }));
        } else {
          if (shouldClear) {
            setNativeValue(el, '');
          }

          // Crisp visible typing animation (~110ms total)
          const steps = Math.max(1, Math.min(5, textToType.length));
          const chunkSize = Math.ceil(textToType.length / steps);
          let current = baseText;
          for (let i = 0; i < textToType.length; i += chunkSize) {
            const chunk = textToType.slice(i, i + chunkSize);
            current += chunk;
            setNativeValue(el, current, chunk);
            if (steps > 1) await sleep(22);
          }
          if (textToType.length === 0) {
            setNativeValue(el, baseText, '');
          }
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }

        const actualVal = el.isContentEditable ? (el.textContent || '') : (el.value || '');
        if (actionObj.submit) {
          await sleep(90);
          dispatchKey(el, 'Enter');
          if (el.form && typeof el.form.requestSubmit === 'function') {
            try { el.form.requestSubmit(); } catch (_) { /* ignore */ }
          } else if (el.form) {
            const sub = el.form.querySelector('button[type="submit"], input[type="submit"]');
            sub?.click?.();
          }
        }
        hideHighlightSoon(420);
        await sleep(110);
        return {
          ok: true,
          note: `Typed "${cleanText(actualVal || textToType, 30)}" into [${actionObj.id}]${actionObj.submit ? ' + Enter' : ''}`,
        };
      }

      case 'select': {
        const el = await resolveElement(actionObj.id);
        await moveCursorToElement(el, label || `Select [${actionObj.id}]`);
        if (el.tagName.toLowerCase() === 'select') {
          const targetVal = String(actionObj.value ?? '').toLowerCase();
          const match = Array.from(el.options).find(
            (o) => o.value.toLowerCase() === targetVal || o.text.trim().toLowerCase() === targetVal
          ) || Array.from(el.options).find(
            (o) => o.text.trim().toLowerCase().includes(targetVal)
          );
          if (!match) {
            hideHighlightSoon(200);
            throw new Error(`Option "${actionObj.value}" not found in [${actionObj.id}]`);
          }
          el.value = match.value;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          hideHighlightSoon();
          return { ok: true, note: `Selected "${cleanText(match.text, 30)}"` };
        }
        throw new Error(`Element [${actionObj.id}] is not a <select>`);
      }

      case 'hover': {
        const el = await resolveElement(actionObj.id);
        const { x, y } = await moveCursorToElement(el, label || `Hover [${actionObj.id}]`);
        const init = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y };
        el.dispatchEvent(new MouseEvent('mouseenter', init));
        el.dispatchEvent(new MouseEvent('mouseover', init));
        el.dispatchEvent(new MouseEvent('mousemove', init));
        hideHighlightSoon(800);
        return { ok: true, note: `Hovered [${actionObj.id}]` };
      }

      case 'scroll': {
        const direction = String(actionObj.direction || 'down').toLowerCase();
        const amount = Number(actionObj.amount) || Math.round(window.innerHeight * 0.65);
        setCursorLabel(label || `Scroll ${direction}`);

        const winScrollable = document.documentElement.scrollHeight > window.innerHeight + 20;
        let container = null;
        if (!winScrollable) {
          // Find largest visible scrollable container (e.g. SPA modals / dashboards)
          let bestArea = 0;
          const allEls = document.querySelectorAll('div, main, section, ul, article');
          for (const node of allEls) {
            if (node === host || host.contains(node)) continue;
            if (node.scrollHeight <= node.clientHeight + 40) continue;
            const cs = window.getComputedStyle(node);
            if (!/(auto|scroll)/.test(cs.overflowY)) continue;
            const r = node.getBoundingClientRect();
            const area = r.width * r.height;
            if (area > bestArea && r.width > 120 && r.height > 120) {
              bestArea = area;
              container = node;
            }
          }
        }

        const beforeY = container ? container.scrollTop : window.scrollY;
        const maxScroll = container
          ? container.scrollHeight - container.clientHeight
          : document.documentElement.scrollHeight;

        if (container) {
          if (direction === 'top') container.scrollTo({ top: 0, behavior: 'smooth' });
          else if (direction === 'bottom') container.scrollTo({ top: maxScroll, behavior: 'smooth' });
          else if (direction === 'up') container.scrollBy({ top: -Math.abs(amount), behavior: 'smooth' });
          else container.scrollBy({ top: Math.abs(amount), behavior: 'smooth' });
        } else {
          if (direction === 'top') window.scrollTo({ top: 0, behavior: 'smooth' });
          else if (direction === 'bottom') window.scrollTo({ top: maxScroll, behavior: 'smooth' });
          else if (direction === 'up') window.scrollBy({ top: -Math.abs(amount), behavior: 'smooth' });
          else window.scrollBy({ top: Math.abs(amount), behavior: 'smooth' });
        }

        await sleep(240);
        const afterY = container ? container.scrollTop : window.scrollY;
        const moved = Math.abs(afterY - beforeY);
        const suffix = moved < 5 ? ' (reached boundary — no more content in this direction)' : '';
        return { ok: true, note: `Scrolled ${direction}${suffix}` };
      }

      case 'press_key': {
        const key = String(actionObj.key || 'Enter');
        const target = document.activeElement || document.body;
        setCursorLabel(label || `Key: ${key}`);
        dispatchKey(target, key);
        await sleep(110);
        return { ok: true, note: `Pressed ${key}` };
      }

      case 'extract': {
        setCursorLabel(label || 'Extract text');
        if (actionObj.selector) {
          const el = document.querySelector(actionObj.selector);
          const extracted = cleanText(el?.innerText || '', 6000);
          return { ok: true, note: `Extracted ${extracted.length} chars`, text: extracted };
        }
        const extracted = cleanText(document.body?.innerText || '', 6000);
        return { ok: true, note: `Extracted ${extracted.length} chars`, text: extracted };
      }

      case 'wait': {
        const ms = Math.max(100, Math.min(5000, Number(actionObj.ms) || 800));
        setCursorLabel(label || `Wait ${ms}ms`);
        await sleep(ms);
        return { ok: true, note: `Waited ${ms}ms` };
      }

      default:
        throw new Error(`Unsupported content action: ${action}`);
    }
  }

  async function runCursorDemo() {
    ensureHostMounted();
    const prevShow = showCursor;
    showCursor = true;
    setAgentVisualState(true, 'CursorPilot');
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    await moveCursorTo(vw * 0.28, vh * 0.28, 'Analyzing page...', 400);
    spawnRipple(vw * 0.28, vh * 0.28);
    await sleep(160);
    await moveCursorTo(vw * 0.62, vh * 0.42, 'Ready to click & type', 460);
    spawnRipple(vw * 0.62, vh * 0.42);
    await sleep(260);
    await moveCursorTo(vw * 0.5, vh * 0.5, 'CursorPilot Ready', 380);
    await sleep(320);
    setAgentVisualState(false);
    showCursor = prevShow;
    return { ok: true };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return false;

    if (msg.type === 'PING') {
      sendResponse({ ok: true, url: location.href, title: document.title });
      return false;
    }

    if (msg.type === 'GET_SNAPSHOT') {
      try {
        if (typeof msg.showBadges === 'boolean') {
          badgesVisible = msg.showBadges;
        }
        const snapshot = extractPageSnapshot({ goal: msg.goal || '' });
        sendResponse({ ok: true, snapshot });
      } catch (err) {
        sendResponse({ ok: false, error: err.message });
      }
      return false;
    }

    if (msg.type === 'SET_AGENT_STATE') {
      if (typeof msg.showCursor === 'boolean') showCursor = msg.showCursor;
      setAgentVisualState(msg.active, msg.label);
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'TOGGLE_BADGES' || msg.type === 'SET_SOM_OVERLAY') {
      badgesVisible = Boolean(msg.show);
      if (badgesVisible) {
        renderBadges(lastSnapshot || extractPageSnapshot());
      } else {
        clearBadges();
      }
      sendResponse({ ok: true, badgesVisible });
      return false;
    }

    if (msg.type === 'MOVE_CURSOR_DEMO') {
      runCursorDemo()
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    if (msg.type === 'EXECUTE_ACTION') {
      if (typeof msg.showCursor === 'boolean') showCursor = msg.showCursor;
      executeAction(msg.action)
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    return false;
  });

  // Update badges softly on scroll/resize if enabled
  let badgeTimer = null;
  function refreshBadgesDebounced() {
    if (!badgesVisible) return;
    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(() => {
      if (lastSnapshot) renderBadges(lastSnapshot);
    }, 120);
  }
  window.addEventListener('scroll', refreshBadgesDebounced, { passive: true });
  window.addEventListener('resize', refreshBadgesDebounced, { passive: true });
})();
