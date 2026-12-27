export const DEFAULT_SETTINGS = {
  provider: 'local_bridge', // 'local_bridge' | 'gemini' | 'openai' | 'anthropic' | 'custom'
  bridgeUrl: 'http://127.0.0.1:49321',
  apiKey: '',
  baseUrl: '',
  model: '',
  language: 'fa', // 'fa' | 'en'
  showCursor: true,
  showElementIds: false,
  visionMode: false,
  maxSteps: 15,
};

const TAG_SYMBOL = {
  a: 'L',
  button: 'B',
  input: 'I',
  textarea: 'T',
  select: 'S',
};

const MAX_TEXT_EXCERPT_COMPACT = 600;
const MAX_BATCH_ACTIONS = 4;

export function estimateTokens(text) {
  if (!text) return 0;
  return Math.ceil(String(text).length / 4);
}

function cleanInline(str, maxLen = 52) {
  if (!str) return '';
  const collapsed = String(str).replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLen) return collapsed;
  return collapsed.slice(0, maxLen - 1) + '…';
}

function formatElementLine(el) {
  const rawTag = String(el.tag || 'el').toLowerCase();
  let tagTok = TAG_SYMBOL[rawTag] || rawTag;
  if (rawTag === 'input' && el.type && el.type !== 'text') {
    tagTok = `I(${el.type})`;
  } else if (rawTag !== 'input' && el.type && el.type !== rawTag) {
    tagTok = `${tagTok}(${el.type})`;
  }

  const parts = [`[${el.id}]`, tagTok];
  if (el.role && el.role !== rawTag && !TAG_SYMBOL[rawTag]) {
    parts.push(`r=${el.role}`);
  }
  if (el.text) parts.push(`"${cleanInline(el.text, 48)}"`);
  if (el.placeholder) parts.push(`ph="${cleanInline(el.placeholder, 32)}"`);
  if (el.name && !el.placeholder && !el.text) parts.push(`n=${cleanInline(el.name, 20)}`);
  if (el.value !== undefined && el.value !== '') parts.push(`v="${cleanInline(el.value, 28)}"`);
  if (el.checked === true) parts.push('✓');
  if (el.disabled === true) parts.push('dis');
  if (el.href) parts.push(`->${cleanInline(el.href, 40)}`);
  if (Array.isArray(el.options) && el.options.length > 0) {
    parts.push(`[${el.options.slice(0, 6).map((o) => cleanInline(o, 18)).join('|')}]`);
  }
  return parts.join(' ');
}

function filterCompactElements(elements) {
  if (!Array.isArray(elements) || elements.length === 0) return [];
  const seenHref = new Set();
  const out = [];

  for (const el of elements) {
    const rawTag = String(el.tag || '').toLowerCase();
    const hasLabel = Boolean(el.text || el.placeholder || el.name || el.value || el.role);
    // Drop unlabeled empty links when we have plenty of elements
    if (rawTag === 'a' && !hasLabel && !el.href) continue;

    // Deduplicate identical href links with same/empty label
    if (rawTag === 'a' && el.href) {
      const key = `${el.href}|${cleanInline(el.text || '', 30).toLowerCase()}`;
      if (seenHref.has(key)) continue;
      seenHref.add(key);
    }

    out.push(el);
  }
  return out.length > 0 ? out : elements;
}

export function formatCompactSnapshot(snapshot, options = {}) {
  if (!snapshot) return 'EMPTY';
  const includeTextExcerpt = options.includeTextExcerpt !== false;

  const lines = [`U: ${snapshot.url || ''}`];
  if (snapshot.title) lines.push(`T: ${cleanInline(snapshot.title, 80)}`);
  if (snapshot.scroll) {
    const s = snapshot.scroll;
    lines.push(`S: y=${s.y}/${s.maxY}`);
  }

  if (Array.isArray(snapshot.headings) && snapshot.headings.length > 0) {
    const hs = snapshot.headings
      .slice(0, 6)
      .map((h) => cleanInline(h.text, 44))
      .join(' | ');
    lines.push(`H: ${hs}`);
  }

  const elements = filterCompactElements(snapshot.elements || []);
  lines.push(`E(${elements.length}):`);
  for (const el of elements) {
    lines.push(formatElementLine(el));
  }

  if (includeTextExcerpt && snapshot.textExcerpt) {
    lines.push(`TXT: ${cleanInline(snapshot.textExcerpt, MAX_TEXT_EXCERPT_COMPACT)}`);
  }

  return lines.join('\n');
}

function elementFingerprint(el) {
  return [
    String(el.tag || '').toLowerCase(),
    String(el.type || ''),
    String(el.name || ''),
    String(el.href || ''),
    cleanInline(el.text || '', 40),
    cleanInline(el.placeholder || '', 32),
  ].join('\x1f');
}

function elementStateSig(el) {
  return `${formatElementLine(el)}`;
}

export function computeSnapshotDiff(prevSnapshot, currSnapshot) {
  const fullText = formatCompactSnapshot(currSnapshot);
  if (!prevSnapshot || !currSnapshot) {
    return { isDelta: false, text: fullText, savedTokens: 0 };
  }

  // URL changed -> always send fresh compact snapshot
  if ((prevSnapshot.url || '') !== (currSnapshot.url || '')) {
    return { isDelta: false, text: fullText, savedTokens: 0 };
  }

  const prevEls = filterCompactElements(prevSnapshot.elements || []);
  const currEls = filterCompactElements(currSnapshot.elements || []);

  if (currEls.length === 0 || prevEls.length === 0) {
    return { isDelta: false, text: fullText, savedTokens: 0 };
  }

  const prevByFp = new Map();
  for (const el of prevEls) {
    prevByFp.set(elementFingerprint(el), el);
  }

  const currFps = new Set();
  const added = [];
  const changed = [];

  for (const el of currEls) {
    const fp = elementFingerprint(el);
    currFps.add(fp);
    const old = prevByFp.get(fp);
    if (!old) {
      added.push(formatElementLine(el));
    } else if (
      elementStateSig(old) !== elementStateSig(el) ||
      old.value !== el.value ||
      old.checked !== el.checked ||
      old.disabled !== el.disabled ||
      old.id !== el.id
    ) {
      changed.push(formatElementLine(el));
    }
  }

  const removedIds = [];
  for (const old of prevEls) {
    if (!currFps.has(elementFingerprint(old))) {
      removedIds.push(`[${old.id}]`);
    }
  }

  const totalChanged = added.length + changed.length + removedIds.length;
  const changeRatio = totalChanged / Math.max(currEls.length, prevEls.length, 1);

  // If more than 35% of the page changed, a fresh snapshot is clearer and safer
  if (changeRatio > 0.35) {
    return { isDelta: false, text: fullText, savedTokens: 0 };
  }

  const lines = ['U: (same)'];
  if (currSnapshot.scroll) {
    const s = currSnapshot.scroll;
    lines.push(`S: y=${s.y}/${s.maxY}`);
  }

  if (totalChanged === 0) {
    lines.push('DIFF: no_element_changes');
  } else {
    if (added.length > 0) {
      lines.push(`ADDED(${added.length}):`);
      for (const a of added) lines.push(a);
    }
    if (changed.length > 0) {
      lines.push(`CHANGED(${changed.length}):`);
      for (const c of changed) lines.push(c);
    }
    if (removedIds.length > 0) {
      lines.push(`REMOVED: ${removedIds.slice(0, 20).join(',')}`);
    }
  }

  const deltaText = lines.join('\n');
  const savedTokens = Math.max(0, estimateTokens(fullText) - estimateTokens(deltaText));
  if (deltaText.length >= fullText.length) {
    return { isDelta: false, text: fullText, savedTokens: 0 };
  }

  return { isDelta: true, text: deltaText, savedTokens };
}

export function buildSystemPrompt(lang = 'fa') {
  const replyLang = lang === 'fa' ? 'Persian' : 'English';
  return [
    'You are CursorPilot, an ultra-efficient browser agent controlling an on-page AI mouse cursor.',
    'Legend: L=link B=button I(type)=input T=textarea S=select ph=placeholder v=value ✓=checked dis=disabled ->href',
    `Reply with EXACTLY ONE JSON object. Keep thought/question/summary concise in ${replyLang}.`,
    'Format: {"thought":"...","action":...} OR batch up to 4 non-navigating steps: {"thought":"...","actions":[{...},{...}]}',
    'Actions:',
    'click:{action:"click",id}',
    'type:{action:"type",id,text,submit?:bool,clear?:bool}',
    'select:{action:"select",id,value}',
    'hover:{action:"hover",id}',
    'scroll:{action:"scroll",direction:"down"|"up"|"top"|"bottom",amount?:num}',
    'press_key:{action:"press_key",key}',
    'navigate:{action:"navigate",url}',
    'extract:{action:"extract",selector?}',
    'wait:{action:"wait",ms}',
    'ask_user:{action:"ask_user",question}',
    'done:{action:"done",summary}',
    'Rules: Target by latest [id]. Batch independent form fills+submit when safe. Use ask_user for personal info/login/CAPTCHA. Never repeat failed actions. Call done when finished.',
  ].join('\n');
}

export function buildAgentMessages(goal, stepHistory = [], latestSnapshotText = '', userReplies = []) {
  const lines = [`GOAL: ${goal}`];

  if (Array.isArray(userReplies) && userReplies.length > 0) {
    lines.push('USER_REPLIES:');
    for (const pair of userReplies.slice(-8)) {
      if (pair.q) lines.push(`- Q: ${cleanInline(pair.q, 140)}`);
      lines.push(`  A: ${cleanInline(pair.a, 240)}`);
    }
  }

  if (stepHistory.length > 0) {
    lines.push('HIST:');
    for (const item of stepHistory.slice(-10)) {
      const target = item.id !== undefined ? `#${item.id}` : (item.detail || '');
      const status = item.ok === false ? 'ERR' : 'OK';
      const note = item.note ? ` -> ${cleanInline(item.note, 64)}` : '';
      lines.push(`- ${item.step}:${item.action} ${target} [${status}]${note}`);
    }
  }

  lines.push('PAGE:');
  lines.push(latestSnapshotText);
  return [{ role: 'user', content: lines.join('\n') }];
}

const VALID_ACTIONS = new Set([
  'click',
  'type',
  'select',
  'hover',
  'scroll',
  'press_key',
  'navigate',
  'extract',
  'wait',
  'ask_user',
  'done',
]);

function extractFirstJsonObject(str) {
  const start = str.indexOf('{');
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escape = false;

  for (let i = start; i < str.length; i++) {
    const ch = str[i];
    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === '\\') {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return str.slice(start, i + 1);
      }
    }
  }
  return null;
}

function validateSingleAction(obj, fallbackThought = '') {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new Error('Action entry must be a JSON object');
  }
  const action = String(obj.action || '').trim().toLowerCase();
  if (!VALID_ACTIONS.has(action)) {
    throw new Error(`Unsupported action: "${obj.action}"`);
  }
  return {
    ...obj,
    action,
    thought: obj.thought ?? fallbackThought ?? '',
  };
}

export function parseAgentResponse(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('Empty model response');
  }

  let candidate = rawText.replace(/[\uFEFF\u200B-\u200D]/g, '').trim();

  const fenceMatch = candidate.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    candidate = fenceMatch[1].trim();
  }

  let parsed;
  let parseErr = null;
  try {
    parsed = JSON.parse(candidate);
  } catch (err) {
    parseErr = err;
  }

  if (parsed === undefined) {
    const firstObj = extractFirstJsonObject(candidate);
    if (firstObj) {
      try {
        parsed = JSON.parse(firstObj);
      } catch (err) {
        parseErr = err;
      }
    }
  }

  if (parsed === undefined) {
    const snippet = cleanInline(candidate, 120);
    throw new Error(`Invalid JSON action from model: ${parseErr?.message || 'Unable to parse JSON'} | snippet: ${snippet}`);
  }

  // Direct array of actions
  if (Array.isArray(parsed)) {
    if (parsed.length === 0) throw new Error('Empty action array from model');
    const actions = parsed.slice(0, MAX_BATCH_ACTIONS).map((item) => validateSingleAction(item));
    return { thought: actions[0].thought || '', actions };
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Model response must be a JSON object');
  }

  // Batched { thought, actions: [...] }
  if (Array.isArray(parsed.actions)) {
    if (parsed.actions.length === 0) throw new Error('Empty "actions" array from model');
    const topThought = typeof parsed.thought === 'string' ? parsed.thought : '';
    const actions = parsed.actions
      .slice(0, MAX_BATCH_ACTIONS)
      .map((item) => validateSingleAction(item, topThought));
    return { thought: topThought || actions[0].thought || '', actions };
  }

  // Single { action, ... }
  const single = validateSingleAction(parsed);
  return { thought: single.thought || '', actions: [single] };
}

export function parseAgentAction(rawText) {
  const { actions } = parseAgentResponse(rawText);
  return actions[0];
}
