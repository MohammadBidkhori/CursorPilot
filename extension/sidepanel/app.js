import { t } from '../lib/i18n.js';
import { DEFAULT_SETTINGS, normalizeVisionMode } from '../lib/protocol.js';
import { DEFAULT_MODELS } from '../lib/providers.js';

const el = (id) => document.getElementById(id);

let settings = { ...DEFAULT_SETTINGS };
let bridgeConnected = false;
let running = false;
let runSeq = 0;
let actionCards = new Map();

function applyLanguage() {
  const lang = settings.language === 'en' ? 'en' : 'fa';
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr';

  el('appName').textContent = t(lang, 'appName');
  el('langSwitchBtn').textContent = t(lang, 'switchLang');
  el('clearBtn').title = t(lang, 'clearChat');
  el('settingsBtn').title = t(lang, 'settings');
  el('inspectBtn').textContent = t(lang, 'inspectPage');
  el('testCursorBtn').textContent = t(lang, 'testCursor');
  el('welcomeTitle').textContent = t(lang, 'welcomeTitle');
  el('welcomeDesc').textContent = t(lang, 'welcomeDesc');
  const setChipLabel = (id, text) => {
    const node = el(id);
    const label = node?.querySelector('.chip-label');
    if (label) label.textContent = text;
    else if (node) node.textContent = text;
  };
  setChipLabel('chipInspect', t(lang, 'quickInspect'));
  setChipLabel('chipSummarize', t(lang, 'quickSummarize'));
  setChipLabel('chipSearch', t(lang, 'quickSearchPrompt'));
  el('promptInput').placeholder = t(lang, 'inputPlaceholder');
  el('sendBtn').title = t(lang, 'send');
  el('sendBtn').setAttribute('aria-label', t(lang, 'send'));
  el('stopBtn').title = t(lang, 'stop');
  el('stopBtn').setAttribute('aria-label', t(lang, 'stop'));
  el('composerHint').textContent = settings.provider === 'local_bridge'
    ? (lang === 'fa' ? 'پل محلی' : 'Local Bridge')
    : settings.provider;

  el('settingsTitle').textContent = t(lang, 'settingsTitle');
  el('backToChatBtn').textContent = t(lang, 'backToChat');
  el('providerLabel').textContent = t(lang, 'providerLabel');
  el('optLocalBridge').textContent = t(lang, 'providerLocalBridge');
  el('optGemini').textContent = t(lang, 'providerGemini');
  el('optOpenAI').textContent = t(lang, 'providerOpenAI');
  el('optAnthropic').textContent = t(lang, 'providerAnthropic');
  el('optCustom').textContent = t(lang, 'providerCustom');
  el('bridgeUrlLabel').textContent = t(lang, 'bridgeUrlLabel');
  el('apiKeyLabel').textContent = t(lang, 'apiKeyLabel');
  el('apiKeyInput').placeholder = t(lang, 'apiKeyPlaceholder');
  el('modelLabel').textContent = t(lang, 'modelLabel');
  el('baseUrlLabel').textContent = t(lang, 'baseUrlLabel');
  el('languageLabel').textContent = t(lang, 'languageLabel');
  el('optLangFa').textContent = t(lang, 'langFa');
  el('optLangEn').textContent = t(lang, 'langEn');
  el('maxStepsLabel').textContent = t(lang, 'maxStepsLabel');
  el('showCursorLabel').textContent = t(lang, 'showCursorLabel');
  el('showElementIdsLabel').textContent = t(lang, 'showElementIdsLabel');
  el('visionModeLabel').textContent = t(lang, 'visionModeLabel');
  el('optVisionSmart').textContent = t(lang, 'visionModeSmart');
  el('optVisionOff').textContent = t(lang, 'visionModeOff');
  el('optVisionAlways').textContent = t(lang, 'visionModeAlways');
  el('visionModeHint').textContent = t(lang, 'visionModeHint');
  el('saveSettingsBtn').textContent = t(lang, 'saveSettings');
  el('setupBannerText').textContent = t(lang, 'setupBannerText');

  updateStatusBadge();
}

function updateSetupBanner() {
  const banner = el('setupBanner');
  if (!banner) return;
  const needsBridge = settings.provider === 'local_bridge' && !bridgeConnected;
  const needsKey = settings.provider !== 'local_bridge' && settings.provider !== 'custom' && !settings.apiKey;
  banner.classList.toggle('hidden', !(needsBridge || needsKey));
}

function updateStatusBadge() {
  const lang = settings.language;
  const badge = el('statusBadge');
  badge.classList.remove('connected', 'api');

  if (settings.provider === 'local_bridge') {
    if (bridgeConnected) {
      badge.classList.add('connected');
      el('statusText').textContent = t(lang, 'bridgeConnected');
    } else {
      el('statusText').textContent = t(lang, 'bridgeDisconnected');
    }
  } else {
    badge.classList.add('api');
    el('statusText').textContent = t(lang, 'providerApi', { provider: settings.provider });
  }
  updateSetupBanner();
}

function updateRunningUI(isRunning) {
  running = Boolean(isRunning);
  el('sendBtn').classList.toggle('hidden', running);
  el('stopBtn').classList.toggle('hidden', !running);
  el('promptInput').disabled = running;
}

function updateProviderFields() {
  const provider = el('providerSelect').value;
  el('bridgeFields').classList.toggle('hidden', provider !== 'local_bridge');
  el('apiFields').classList.toggle('hidden', provider === 'local_bridge');
  el('baseUrlField').classList.toggle('hidden', provider !== 'custom' && provider !== 'openai');
  el('modelInput').placeholder = DEFAULT_MODELS[provider] || '';
}

function populateSettingsForm() {
  el('providerSelect').value = settings.provider;
  el('bridgeUrlInput').value = settings.bridgeUrl || DEFAULT_SETTINGS.bridgeUrl;
  el('apiKeyInput').value = settings.apiKey || '';
  el('modelInput').value = settings.model || '';
  el('baseUrlInput').value = settings.baseUrl || '';
  el('languageSelect').value = settings.language || 'fa';
  el('maxStepsInput').value = settings.maxSteps || DEFAULT_SETTINGS.maxSteps;
  el('showCursorInput').checked = settings.showCursor !== false;
  el('showElementIdsInput').checked = Boolean(settings.showElementIds);
  el('visionModeSelect').value = normalizeVisionMode(settings.visionMode);
  updateProviderFields();
}

function hideWelcome() {
  const w = el('welcomeBox');
  if (w) w.classList.add('hidden');
}

function scrollTimeline() {
  const tl = el('timeline');
  tl.scrollTop = tl.scrollHeight;
}

function addMessage(cls, text) {
  hideWelcome();
  const div = document.createElement('div');
  div.className = `msg ${cls}`;
  div.textContent = text;
  el('timeline').appendChild(div);
  scrollTimeline();
  return div;
}

function actionLabel(actionName) {
  const lang = settings.language;
  const map = {
    click: 'actionClick',
    type: 'actionType',
    select: 'actionSelect',
    hover: 'actionHover',
    scroll: 'actionScroll',
    press_key: 'actionPressKey',
    navigate: 'actionNavigate',
    extract: 'actionExtract',
    see_screen: 'actionSeeScreen',
    wait: 'actionWait',
    done: 'actionDone',
    snapshot: 'actionSnapshot',
  };
  return t(lang, map[actionName] || actionName);
}

function renderActionCard(step, actionObj) {
  hideWelcome();
  const card = document.createElement('div');
  card.className = 'action-card';

  const detail = [];
  if (actionObj.id !== undefined) detail.push(`[${actionObj.id}]`);
  if (actionObj.text) detail.push(`"${actionObj.text}"`);
  if (actionObj.url) detail.push(actionObj.url);
  if (actionObj.direction) detail.push(actionObj.direction);
  if (actionObj.key) detail.push(actionObj.key);
  if (actionObj.value) detail.push(`"${actionObj.value}"`);

  const head = document.createElement('div');
  head.className = 'action-head';

  const tag = document.createElement('span');
  tag.className = 'action-tag';

  const dot = document.createElement('span');
  dot.className = 'action-status-dot';
  tag.appendChild(dot);

  const labelSpan = document.createElement('span');
  labelSpan.textContent = actionLabel(actionObj.action);
  tag.appendChild(labelSpan);

  if (detail.length > 0) {
    const code = document.createElement('code');
    code.className = 'el-id';
    code.dir = 'ltr';
    code.textContent = detail.join(' ');
    tag.appendChild(code);
  }

  const stepSpan = document.createElement('span');
  stepSpan.className = 'action-step';
  stepSpan.textContent = t(settings.language, 'stepLabel', { step });

  head.appendChild(tag);
  head.appendChild(stepSpan);

  const body = document.createElement('div');
  body.className = 'action-body';
  body.textContent = actionObj.thought || '';

  card.appendChild(head);
  card.appendChild(body);

  el('timeline').appendChild(card);
  actionCards.set(`${runSeq}:${step}`, card);
  scrollTimeline();
  return card;
}

function updateActionCardResult(step, ok, result, error) {
  const card = actionCards.get(`${runSeq}:${step}`);
  if (!card) return;
  card.classList.add(ok ? 'ok' : 'fail');
  const body = card.querySelector('.action-body');
  if (body) {
    const extra = ok ? (result?.note || '') : (error || 'Failed');
    if (extra) body.textContent = body.textContent ? `${body.textContent} — ${extra}` : extra;
  }
  scrollTimeline();
}

function addSnapshotCard(snapshot, compactSnapshot, estTokens) {
  hideWelcome();
  const card = document.createElement('div');
  card.className = 'action-card ok';

  const head = document.createElement('div');
  head.className = 'action-head';

  const tag = document.createElement('span');
  tag.className = 'action-tag';
  tag.textContent = t(settings.language, 'snapshotTitle');

  const meta = document.createElement('span');
  meta.className = 'action-step';
  meta.textContent = `${t(settings.language, 'elementsCount', { count: snapshot.elementCount })} • ${t(settings.language, 'estTokens', { tokens: estTokens })}`;

  head.appendChild(tag);
  head.appendChild(meta);

  const pre = document.createElement('pre');
  pre.className = 'snapshot-box';
  pre.textContent = compactSnapshot;

  const copyRow = document.createElement('div');
  copyRow.className = 'copy-row';
  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'mini-btn';
  copyBtn.textContent = t(settings.language, 'copy');
  copyBtn.addEventListener('click', () => {
    navigator.clipboard.writeText(compactSnapshot).then(() => {
      copyBtn.textContent = t(settings.language, 'copied');
      setTimeout(() => (copyBtn.textContent = t(settings.language, 'copy')), 1500);
    });
  });
  copyRow.appendChild(copyBtn);

  card.appendChild(head);
  card.appendChild(pre);
  card.appendChild(copyRow);
  el('timeline').appendChild(card);
  scrollTimeline();
}

function updateTabDisplay(tab) {
  if (!tab || !tab.url) {
    el('tabHost').textContent = t(settings.language, 'noActiveTab');
    el('tabMeta').textContent = '';
    return;
  }
  try {
    const u = new URL(tab.url);
    el('tabHost').textContent = tab.title || u.hostname;
    el('tabMeta').textContent = u.hostname + u.pathname;
  } catch (_) {
    el('tabHost').textContent = tab.title || tab.url;
    el('tabMeta').textContent = '';
  }
}

async function refreshState() {
  const res = await chrome.runtime.sendMessage({ type: 'GET_STATE' }).catch(() => null);
  if (!res?.ok) return;
  settings = { ...DEFAULT_SETTINGS, ...res.settings };
  bridgeConnected = Boolean(res.bridgeConnected);
  updateRunningUI(res.running);
  updateTabDisplay(res.tab);
  applyLanguage();
  populateSettingsForm();
  if (res.tokenTotals && (res.tokenTotals.input > 0 || res.tokenTotals.output > 0)) {
    const bar = el('tokenBar');
    bar.classList.remove('hidden');
    bar.textContent = t(settings.language, 'tokenUsage', res.tokenTotals);
  }
}

async function runInspect() {
  const res = await chrome.runtime.sendMessage({ type: 'INSPECT_ACTIVE_TAB' });
  if (!res?.ok) {
    addMessage('error', res?.error || t(settings.language, 'unknownError'));
    return;
  }
  el('tabMeta').textContent = `${t(settings.language, 'elementsCount', { count: res.snapshot.elementCount })} • ${t(settings.language, 'estTokens', { tokens: res.estTokens })}`;
  addSnapshotCard(res.snapshot, res.compactSnapshot, res.estTokens);
}

async function runTestCursor() {
  const res = await chrome.runtime.sendMessage({ type: 'TEST_CURSOR' });
  if (!res?.ok) {
    addMessage('error', res?.error || t(settings.language, 'unknownError'));
    return;
  }
  addMessage('done', t(settings.language, 'cursorDemoDone'));
}

async function submitTask(goalText) {
  const goal = String(goalText || '').trim();
  if (!goal || running) return;
  addMessage('user', goal);
  el('promptInput').value = '';
  el('promptInput').style.height = 'auto';

  const res = await chrome.runtime.sendMessage({ type: 'RUN_TASK', goal });
  if (!res?.ok) {
    addMessage('error', res?.error || t(settings.language, 'unknownError'));
  }
}

function toggleSettings(show) {
  el('settingsView').classList.toggle('hidden', !show);
  el('chatView').classList.toggle('hidden', show);
  if (show) populateSettingsForm();
}

// --- Event Listeners ---
el('settingsBtn').addEventListener('click', () => {
  const isHidden = el('settingsView').classList.contains('hidden');
  toggleSettings(isHidden);
});

el('backToChatBtn').addEventListener('click', () => toggleSettings(false));
el('setupBanner')?.addEventListener('click', () => toggleSettings(true));

el('providerSelect').addEventListener('change', updateProviderFields);

el('langSwitchBtn').addEventListener('click', async () => {
  const nextLang = settings.language === 'fa' ? 'en' : 'fa';
  const res = await chrome.runtime.sendMessage({
    type: 'SAVE_SETTINGS',
    settings: { language: nextLang },
  });
  if (res?.ok) {
    settings = res.settings;
    applyLanguage();
  }
});

el('clearBtn').addEventListener('click', () => {
  const tl = el('timeline');
  const welcome = el('welcomeBox');
  tl.innerHTML = '';
  if (welcome) {
    welcome.classList.remove('hidden');
    tl.appendChild(welcome);
  }
  actionCards.clear();
  el('tokenBar').classList.add('hidden');
  chrome.runtime.sendMessage({ type: 'CLEAR_CHAT' }).catch(() => {});
});

el('inspectBtn').addEventListener('click', runInspect);
el('testCursorBtn').addEventListener('click', runTestCursor);

el('chipInspect').addEventListener('click', runInspect);
el('chipSummarize').addEventListener('click', () => submitTask(t(settings.language, 'quickSummarize')));
el('chipSearch').addEventListener('click', () => submitTask(t(settings.language, 'quickSearchPrompt')));

el('composerForm').addEventListener('submit', (e) => {
  e.preventDefault();
  submitTask(el('promptInput').value);
});

el('promptInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    submitTask(el('promptInput').value);
  }
});

el('promptInput').addEventListener('input', () => {
  const ta = el('promptInput');
  ta.style.height = 'auto';
  ta.style.height = `${Math.min(110, ta.scrollHeight)}px`;
});

el('stopBtn').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'STOP_AGENT' });
});

el('settingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const next = {
    provider: el('providerSelect').value,
    bridgeUrl: el('bridgeUrlInput').value.trim() || DEFAULT_SETTINGS.bridgeUrl,
    apiKey: el('apiKeyInput').value.trim(),
    model: el('modelInput').value.trim(),
    baseUrl: el('baseUrlInput').value.trim(),
    language: el('languageSelect').value,
    maxSteps: Math.max(1, Math.min(40, Number(el('maxStepsInput').value) || DEFAULT_SETTINGS.maxSteps)),
    showCursor: el('showCursorInput').checked,
    showElementIds: el('showElementIdsInput').checked,
    visionMode: normalizeVisionMode(el('visionModeSelect').value),
  };
  const res = await chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings: next });
  if (res?.ok) {
    settings = res.settings;
    bridgeConnected = Boolean(res.bridgeConnected);
    applyLanguage();
    const toast = el('settingsToast');
    toast.textContent = t(settings.language, 'settingsSaved');
    toast.classList.remove('hidden');
    setTimeout(() => toast.classList.add('hidden'), 1800);
  }
});

// Listen for background events
chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.type !== 'AGENT_EVENT' || !msg.event) return;
  const ev = msg.event;

  switch (ev.kind) {
    case 'bridge_status':
      bridgeConnected = Boolean(ev.connected);
      updateStatusBadge();
      break;
    case 'status':
      if (ev.running && !running) runSeq++;
      updateRunningUI(ev.running);
      break;
    case 'tokens':
      if (ev.usage) {
        const bar = el('tokenBar');
        bar.classList.remove('hidden');
        bar.textContent = t(settings.language, 'tokenUsage', ev.usage);
      }
      break;
    case 'thought':
      addMessage('thought', ev.text);
      break;
    case 'message':
      addMessage(ev.role || 'assistant', ev.text);
      break;
    case 'action':
      renderActionCard(ev.step, ev.action);
      break;
    case 'result':
      updateActionCardResult(ev.step, ev.ok, ev.result, ev.error);
      break;
    case 'ask_user': {
      hideWelcome();
      const card = document.createElement('div');
      card.className = 'msg ask';
      const title = document.createElement('div');
      title.className = 'ask-title';
      title.textContent = t(settings.language, 'actionAskUser');
      const body = document.createElement('div');
      body.textContent = ev.question || '';
      const hint = document.createElement('div');
      hint.className = 'ask-hint';
      hint.textContent = t(settings.language, 'askUserHint');
      card.appendChild(title);
      card.appendChild(body);
      card.appendChild(hint);
      el('timeline').appendChild(card);
      scrollTimeline();
      setTimeout(() => el('promptInput')?.focus(), 50);
      break;
    }
    case 'done':
      addMessage('done', ev.summary || t(settings.language, 'taskDone'));
      break;
    case 'error':
      addMessage('error', ev.message || t(settings.language, 'unknownError'));
      break;
  }
});

// Keep active tab display fresh when switching tabs
chrome.tabs?.onActivated?.addListener(() => {
  refreshState();
});
chrome.tabs?.onUpdated?.addListener((_tabId, info) => {
  if (info.status === 'complete') refreshState();
});

refreshState();
