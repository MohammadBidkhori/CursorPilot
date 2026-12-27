import {
  DEFAULT_SETTINGS,
  normalizeVisionMode,
  formatCompactSnapshot,
  computeSnapshotDiff,
  estimateTokens,
  buildSystemPrompt,
  buildAgentMessages,
  parseAgentResponse,
} from './lib/protocol.js';
import { callLLM } from './lib/providers.js';
import { t } from './lib/i18n.js';

const STORAGE_SETTINGS_KEY = 'cp_settings';

let currentSettings = { ...DEFAULT_SETTINGS };
let bridgeConnected = false;
let bridgePollTimer = null;
let bridgePollInFlight = false;

const runState = {
  running: false,
  inApiLoop: false,
  aborted: false,
  abortController: null,
  tabId: null,
  stepHistory: [],
  tokenTotals: { input: 0, output: 0 },
  bridgeTaskId: null,
};

let sessionState = {
  originalGoal: '',
  userReplies: [],
  waitingForUser: false,
  lastQuestion: '',
};

function resetSession() {
  sessionState = {
    originalGoal: '',
    userReplies: [],
    waitingForUser: false,
    lastQuestion: '',
  };
  runState.stepHistory = [];
  runState.tokenTotals = { input: 0, output: 0 };
}

function emitEvent(event) {
  chrome.runtime.sendMessage({ type: 'AGENT_EVENT', event }).catch(() => {
    // Side panel might be closed
  });
}

async function loadSettings() {
  const data = await chrome.storage.local.get(STORAGE_SETTINGS_KEY);
  currentSettings = { ...DEFAULT_SETTINGS, ...(data[STORAGE_SETTINGS_KEY] || {}) };
  return currentSettings;
}

async function saveSettings(partial) {
  currentSettings = { ...DEFAULT_SETTINGS, ...currentSettings, ...partial };
  await chrome.storage.local.set({ [STORAGE_SETTINGS_KEY]: currentSettings });
  // Sync badge visibility on active tab
  const tab = await getActiveTab().catch(() => null);
  if (tab?.id && isScriptableUrl(tab.url)) {
    chrome.tabs.sendMessage(tab.id, {
      type: 'TOGGLE_BADGES',
      show: Boolean(currentSettings.showElementIds),
    }).catch(() => {});
  }
  if (currentSettings.provider === 'local_bridge') {
    scheduleBridgePoll(100);
  } else {
    setBridgeStatus(false);
  }
  return currentSettings;
}

function isScriptableUrl(url) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return false;
  if (/^https?:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/i.test(url)) {
    return false;
  }
  return true;
}

function makeRestrictedSnapshot(tab) {
  const url = tab?.url || 'chrome://newtab';
  const title = tab?.title || '';
  const compactSnapshot = `U: ${url} (RESTRICTED_PAGE: cannot inspect/click here; call navigate with an https:// URL first)\nE(0):`;
  return {
    tab,
    restricted: true,
    snapshot: { url, title, elements: [], elementCount: 0, restricted: true },
    compactSnapshot,
    estTokens: estimateTokens(compactSnapshot),
  };
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

async function ensureContentScript(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (!tab || !isScriptableUrl(tab.url)) {
    throw new Error(t(currentSettings.language, 'restrictedPage'));
  }

  try {
    const ping = await chrome.tabs.sendMessage(tabId, { type: 'PING' });
    if (ping?.ok) return tab;
  } catch (_) {
    // Content script not injected yet
  }

  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content.js'],
  });
  await new Promise((r) => setTimeout(r, 120));
  return tab;
}

async function getTabSnapshot(tabId, goal = '', options = {}) {
  const tab = await chrome.tabs.get(tabId);
  if (!tab || !isScriptableUrl(tab.url)) {
    if (options.allowRestricted) {
      return makeRestrictedSnapshot(tab);
    }
    throw new Error(t(currentSettings.language, 'restrictedPage'));
  }

  await ensureContentScript(tabId);
  const res = await chrome.tabs.sendMessage(tabId, {
    type: 'GET_SNAPSHOT',
    showBadges: Boolean(currentSettings.showElementIds),
    goal,
  });
  if (!res?.ok) {
    throw new Error(res?.error || 'Failed to read page snapshot');
  }
  const compactSnapshot = formatCompactSnapshot(res.snapshot);
  const estTokens = estimateTokens(compactSnapshot);
  return { tab, restricted: false, snapshot: res.snapshot, compactSnapshot, estTokens };
}

async function setTabAgentState(tabId, active, label = '') {
  try {
    await chrome.tabs.sendMessage(tabId, {
      type: 'SET_AGENT_STATE',
      active,
      label,
      showCursor: Boolean(currentSettings.showCursor),
    });
  } catch (_) {
    // Ignore restricted/closed tab
  }
}

async function downscaleDataUrl(dataUrl, maxWidth = 960, quality = 0.48) {
  try {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    const bitmap = await createImageBitmap(blob);
    const scale = bitmap.width > maxWidth ? maxWidth / bitmap.width : 1;
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close?.();
    const outBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
    const buf = new Uint8Array(await outBlob.arrayBuffer());
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < buf.length; i += chunk) {
      binary += String.fromCharCode(...buf.subarray(i, i + chunk));
    }
    return `data:image/jpeg;base64,${btoa(binary)}`;
  } catch (_) {
    return dataUrl;
  }
}

async function captureSoMScreenshot(tabId) {
  let raw = null;
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'SET_SOM_OVERLAY', show: true }).catch(() => {});
    await new Promise((r) => setTimeout(r, 35));
    raw = await chrome.tabs.captureVisibleTab(null, { format: 'jpeg', quality: 55 });
  } catch (_) {
    return null;
  } finally {
    await chrome.tabs.sendMessage(tabId, {
      type: 'SET_SOM_OVERLAY',
      show: Boolean(currentSettings.showElementIds),
    }).catch(() => {});
  }
  if (!raw) return null;
  return downscaleDataUrl(raw, 768, 0.42);
}

async function waitForTabComplete(tabId, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (runState.aborted) return;
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return;
    if (tab.status === 'complete') {
      await new Promise((r) => setTimeout(r, 160));
      return;
    }
    await new Promise((r) => setTimeout(r, 120));
  }
}

function setBridgeStatus(connected) {
  if (bridgeConnected !== connected) {
    bridgeConnected = connected;
    emitEvent({ kind: 'bridge_status', connected });
  }
}

function getBridgeBaseUrl() {
  return String(currentSettings.bridgeUrl || DEFAULT_SETTINGS.bridgeUrl).replace(/\/+$/, '');
}

async function bridgeFetch(path, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs || 5000);
  try {
    const res = await fetch(`${getBridgeBaseUrl()}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Bridge HTTP ${res.status}`);
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

function normalizeNavigateUrl(raw) {
  let url = String(raw || '').trim();
  if (!url) throw new Error('Empty navigate URL');
  if (/^(javascript|data|file|chrome|chrome-extension|edge|about):/i.test(url)) {
    throw new Error(`Blocked unsafe URL scheme: ${url}`);
  }
  if (!/^https?:\/\//i.test(url)) {
    url = `https://${url}`;
  }
  // Validate URL syntax
  const parsed = new URL(url);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Invalid URL protocol: ${parsed.protocol}`);
  }
  return parsed.href;
}

async function executeTabActionOrNavigate(tabId, actionObj) {
  if (actionObj.action === 'navigate') {
    const url = normalizeNavigateUrl(actionObj.url);
    await chrome.tabs.update(tabId, { url });
    await waitForTabComplete(tabId);
    return { ok: true, note: `Navigated to ${url}` };
  }

  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || !isScriptableUrl(tab.url)) {
    throw new Error('Cannot click/type on a Chrome system page. Use navigate to open an http/https website first.');
  }

  await ensureContentScript(tabId);
  const res = await chrome.tabs.sendMessage(tabId, {
    type: 'EXECUTE_ACTION',
    action: actionObj,
    showCursor: Boolean(currentSettings.showCursor),
  });
  if (!res?.ok) {
    throw new Error(res?.error || `Action ${actionObj.action} failed`);
  }
  return res;
}

// --- Direct LLM API Loop ---
async function runDirectApiLoop(goal, tabId, continueSession = false) {
  const settings = await loadSettings();
  if (settings.provider !== 'custom' && !settings.apiKey) {
    emitEvent({ kind: 'error', message: t(settings.language, 'missingApiKey') });
    return;
  }

  runState.running = true;
  runState.inApiLoop = true;
  runState.aborted = false;
  runState.abortController = new AbortController();
  runState.tabId = tabId;
  if (!continueSession) {
    runState.stepHistory = [];
    runState.tokenTotals = { input: 0, output: 0 };
  }

  emitEvent({ kind: 'status', running: true });
  const maxSteps = Math.max(1, Math.min(40, Number(settings.maxSteps) || DEFAULT_SETTINGS.maxSteps));
  const systemPrompt = buildSystemPrompt(settings.language);
  const visionPref = normalizeVisionMode(settings.visionMode);
  let lastSnapshot = null;
  let lastVisionUrl = '';
  let totalSavedTokens = 0;
  let pendingExtractedText = '';
  let lastActionSig = '';
  let repeatCount = 0;
  let forceNextVision = false;
  let forceFullSnapshot = false;
  let prevStepFailed = false;
  let consecutiveParseErrors = 0;

  try {
    for (let step = 1; step <= maxSteps; step++) {
      if (runState.aborted) {
        emitEvent({ kind: 'done', summary: t(settings.language, 'stoppedByUser'), stopped: true });
        return;
      }

      const snapData = await getTabSnapshot(tabId, goal, { allowRestricted: true });
      let pageContextText = snapData.compactSnapshot;
      if (snapData.restricted) {
        lastSnapshot = null;
      } else {
        await setTabAgentState(tabId, true, 'CursorPilot...');
        const diff = computeSnapshotDiff(lastSnapshot, snapData.snapshot, {
          forceFull: forceFullSnapshot,
        });
        forceFullSnapshot = false;
        lastSnapshot = snapData.snapshot;
        totalSavedTokens += diff.savedTokens || 0;
        pageContextText = diff.text;
      }

      const currUrl = snapData.snapshot?.url || '';
      const needVision = !snapData.restricted && (
        visionPref === 'always' ||
        forceNextVision ||
        (visionPref === 'smart' && (currUrl !== lastVisionUrl || prevStepFailed))
      );
      forceNextVision = false;

      let screenshotDataUrl = null;
      if (needVision) {
        screenshotDataUrl = await captureSoMScreenshot(tabId);
        if (screenshotDataUrl) lastVisionUrl = currUrl;
      }

      const messages = buildAgentMessages(
        goal,
        runState.stepHistory,
        pageContextText,
        sessionState.userReplies,
        pendingExtractedText
      );
      pendingExtractedText = '';
      let llmRes;
      try {
        llmRes = await callLLM({
          settings,
          systemPrompt,
          messages,
          screenshotDataUrl,
          signal: runState.abortController?.signal,
        });
      } catch (llmErr) {
        if (llmErr?.name === 'AbortError' || runState.aborted) {
          emitEvent({ kind: 'done', summary: t(settings.language, 'stoppedByUser'), stopped: true });
          return;
        }
        throw llmErr;
      }
      const { text, usage } = llmRes;

      runState.tokenTotals.input += usage.inputTokens || 0;
      runState.tokenTotals.output += usage.outputTokens || 0;
      emitEvent({
        kind: 'tokens',
        usage: { ...runState.tokenTotals, saved: totalSavedTokens },
      });

      if (runState.aborted) {
        emitEvent({ kind: 'done', summary: t(settings.language, 'stoppedByUser'), stopped: true });
        return;
      }

      let parsedRes;
      try {
        parsedRes = parseAgentResponse(text);
        consecutiveParseErrors = 0;
      } catch (parseErr) {
        consecutiveParseErrors++;
        if (consecutiveParseErrors >= 2) {
          throw parseErr;
        }
        runState.stepHistory.push({
          step,
          action: 'parse_error',
          ok: false,
          note: 'Response format error — reply with ONE JSON object containing a valid string "action" field',
        });
        forceFullSnapshot = true;
        continue;
      }
      const { thought, actions } = parsedRes;
      if (thought) {
        emitEvent({ kind: 'thought', step, text: thought });
      }

      // Execute single or batched actions sequentially
      for (let i = 0; i < actions.length; i++) {
        if (runState.aborted) {
          emitEvent({ kind: 'done', summary: t(settings.language, 'stoppedByUser'), stopped: true });
          return;
        }

        const actionObj = actions[i];
        const displayStep = actions.length > 1 ? `${step}.${i + 1}` : step;

        if (actionObj.action === 'ask_user') {
          const question = actionObj.question || actionObj.thought || thought || '';
          sessionState.waitingForUser = true;
          sessionState.lastQuestion = question;
          emitEvent({ kind: 'ask_user', question });
          return;
        }

        if (actionObj.action === 'see_screen') {
          forceNextVision = true;
          forceFullSnapshot = true;
          emitEvent({ kind: 'action', step: displayStep, action: actionObj, status: 'running' });
          emitEvent({ kind: 'result', step: displayStep, action: actionObj, ok: true, result: { note: 'Captured SoM screenshot' } });
          runState.stepHistory.push({ step: displayStep, action: 'see_screen', ok: true, note: 'Visual view attached' });
          break;
        }

        if (actionObj.action === 'done') {
          sessionState.waitingForUser = false;
          sessionState.originalGoal = '';
          emitEvent({
            kind: 'done',
            summary: actionObj.summary || actionObj.thought || thought || t(settings.language, 'taskDone'),
          });
          return;
        }

        const sig = JSON.stringify([
          actionObj.action,
          actionObj.id ?? '',
          actionObj.selector ?? '',
          actionObj.url ?? '',
          actionObj.direction ?? '',
        ]);
        if (sig === lastActionSig) {
          repeatCount++;
        } else {
          lastActionSig = sig;
          repeatCount = 1;
        }

        if (repeatCount >= 3) {
          emitEvent({
            kind: 'done',
            summary: settings.language === 'fa'
              ? `برای جلوگیری از تکرار بی‌نهایت اکشن "${actionObj.action}" متوقف شد.`
              : `Stopped automatically to prevent repeating "${actionObj.action}".`,
          });
          return;
        }

        emitEvent({ kind: 'action', step: displayStep, action: actionObj, status: 'running' });
        await setTabAgentState(tabId, true, actionObj.thought || thought || actionObj.action);

        try {
          const result = await executeTabActionOrNavigate(tabId, actionObj);
          prevStepFailed = false;
          if (actionObj.action === 'extract' && result.text) {
            pendingExtractedText = result.text;
          }
          const note = repeatCount >= 2
            ? `${result.note || 'OK'} (Already executed; DO NOT repeat — call done or choose another action)`
            : (result.note || '');
          runState.stepHistory.push({
            step: displayStep,
            action: actionObj.action,
            id: actionObj.id,
            detail: actionObj.url || actionObj.direction || actionObj.key || '',
            ok: true,
            note,
          });
          emitEvent({ kind: 'result', step: displayStep, action: actionObj, ok: true, result });

          // Navigation changes the page; break batch and re-snapshot next turn
          if (actionObj.action === 'navigate') {
            lastSnapshot = null;
            break;
          }

          // Detect navigation triggered by click / submit / Enter
          if (
            actionObj.action === 'click' ||
            (actionObj.action === 'type' && actionObj.submit) ||
            (actionObj.action === 'press_key' && String(actionObj.key || '').toLowerCase() === 'enter')
          ) {
            const tabNow = await chrome.tabs.get(tabId).catch(() => null);
            if (tabNow?.status === 'loading') {
              await waitForTabComplete(tabId, 10000);
              lastSnapshot = null;
              break;
            }
          }
        } catch (err) {
          prevStepFailed = true;
          runState.stepHistory.push({
            step: displayStep,
            action: actionObj.action,
            id: actionObj.id,
            ok: false,
            note: err.message,
          });
          emitEvent({ kind: 'result', step: displayStep, action: actionObj, ok: false, error: err.message });
          break; // Stop batch on error so the model can recover with fresh snapshot
        }

        if (i < actions.length - 1) {
          await new Promise((r) => setTimeout(r, 70));
        }
      }

      await new Promise((r) => setTimeout(r, 90));
    }

    emitEvent({
      kind: 'done',
      summary: `Reached max steps (${maxSteps}).`,
    });
  } catch (err) {
    if (err?.name === 'AbortError' || runState.aborted) {
      emitEvent({ kind: 'done', summary: t(settings.language, 'stoppedByUser'), stopped: true });
    } else {
      emitEvent({ kind: 'error', message: err.message || t(settings.language, 'unknownError') });
    }
  } finally {
    await setTabAgentState(tabId, false);
    runState.abortController = null;
    runState.inApiLoop = false;
    runState.running = false;
    runState.aborted = false;
    emitEvent({ kind: 'status', running: false });
  }
}

// --- Local Bridge Mode ---
async function submitBridgeTask(goal, tabId) {
  runState.running = true;
  runState.aborted = false;
  runState.tabId = tabId;
  emitEvent({ kind: 'status', running: true });

  try {
    const snapData = await getTabSnapshot(tabId, goal, { allowRestricted: true });
    const res = await bridgeFetch('/ext/task', {
      method: 'POST',
      body: JSON.stringify({
        task: goal,
        language: currentSettings.language,
        tab: { id: snapData.tab.id, url: snapData.tab.url, title: snapData.tab.title },
        snapshot: snapData.snapshot,
        compactSnapshot: snapData.compactSnapshot,
        estTokens: snapData.estTokens,
      }),
    });
    runState.bridgeTaskId = res.taskId || null;
    setBridgeStatus(true);
    if (!snapData.restricted) {
      await setTabAgentState(tabId, true, goal.slice(0, 40));
    }
    emitEvent({
      kind: 'message',
      role: 'assistant',
      text: t(currentSettings.language, 'waitingLocalAgent'),
    });
    scheduleBridgePoll(250);
  } catch (err) {
    setBridgeStatus(false);
    runState.running = false;
    emitEvent({ kind: 'status', running: false });
    emitEvent({ kind: 'error', message: t(currentSettings.language, 'bridgeError') });
  }
}

async function handleBridgeCommand(cmd) {
  const activeTab = runState.tabId
    ? await chrome.tabs.get(runState.tabId).catch(() => null)
    : await getActiveTab();
  const tabId = activeTab?.id || null;

  try {
    if (cmd.type === 'snapshot') {
      if (!tabId) throw new Error(t(currentSettings.language, 'noActiveTab'));
      const snapData = await getTabSnapshot(tabId, '', { allowRestricted: true });
      await bridgeFetch('/ext/result', {
        method: 'POST',
        body: JSON.stringify({
          id: cmd.id,
          ok: true,
          tab: { id: snapData.tab.id, url: snapData.tab.url, title: snapData.tab.title },
          snapshot: snapData.snapshot,
          compactSnapshot: snapData.compactSnapshot,
          estTokens: snapData.estTokens,
        }),
      });
      return;
    }

    if (cmd.type === 'action') {
      if (!tabId) throw new Error(t(currentSettings.language, 'noActiveTab'));
      const actionObj = cmd.action || {};
      const step = (runState.stepHistory.length || 0) + 1;

      if (actionObj.thought) {
        emitEvent({ kind: 'thought', step, text: actionObj.thought });
      }
      emitEvent({ kind: 'action', step, action: actionObj, status: 'running' });
      await setTabAgentState(tabId, true, actionObj.thought || actionObj.action);

      const result = await executeTabActionOrNavigate(tabId, actionObj);
      let snapData = null;
      try {
        snapData = await getTabSnapshot(tabId);
      } catch (_) {
        // Might be navigating to a restricted page
      }

      runState.stepHistory.push({
        step,
        action: actionObj.action,
        id: actionObj.id,
        ok: true,
        note: result.note || '',
      });
      emitEvent({ kind: 'result', step, action: actionObj, ok: true, result });

      await bridgeFetch('/ext/result', {
        method: 'POST',
        body: JSON.stringify({
          id: cmd.id,
          ok: true,
          result,
          tab: snapData ? { id: snapData.tab.id, url: snapData.tab.url, title: snapData.tab.title } : null,
          snapshot: snapData?.snapshot || null,
          compactSnapshot: snapData?.compactSnapshot || null,
          estTokens: snapData?.estTokens || 0,
        }),
      });
      return;
    }

    if (cmd.type === 'message') {
      emitEvent({ kind: 'message', role: 'assistant', text: cmd.text || '' });
      await bridgeFetch('/ext/result', {
        method: 'POST',
        body: JSON.stringify({ id: cmd.id, ok: true }),
      });
      return;
    }

    if (cmd.type === 'done') {
      if (tabId) await setTabAgentState(tabId, false);
      runState.running = false;
      runState.aborted = false;
      runState.stepHistory = [];
      emitEvent({ kind: 'done', summary: cmd.text || t(currentSettings.language, 'taskDone') });
      emitEvent({ kind: 'status', running: false });
      await bridgeFetch('/ext/result', {
        method: 'POST',
        body: JSON.stringify({ id: cmd.id, ok: true }),
      });
      return;
    }

    await bridgeFetch('/ext/result', {
      method: 'POST',
      body: JSON.stringify({ id: cmd.id, ok: false, error: `Unknown command: ${cmd.type}` }),
    });
  } catch (err) {
    emitEvent({ kind: 'error', message: err.message });
    await bridgeFetch('/ext/result', {
      method: 'POST',
      body: JSON.stringify({ id: cmd.id, ok: false, error: err.message }),
    }).catch(() => {});
  }
}

async function pollBridgeOnce() {
  if (bridgePollInFlight || currentSettings.provider !== 'local_bridge') return;
  bridgePollInFlight = true;
  try {
    const activeTab = await getActiveTab().catch(() => null);
    await bridgeFetch('/ext/heartbeat', {
      method: 'POST',
      timeoutMs: 2500,
      body: JSON.stringify({
        running: runState.running,
        tab: activeTab ? { id: activeTab.id, url: activeTab.url, title: activeTab.title } : null,
      }),
    });
    setBridgeStatus(true);

    const poll = await bridgeFetch('/ext/poll', { timeoutMs: 3000 });
    if (poll?.command) {
      await handleBridgeCommand(poll.command);
    }
  } catch (_) {
    setBridgeStatus(false);
  } finally {
    bridgePollInFlight = false;
    if (currentSettings.provider === 'local_bridge') {
      scheduleBridgePoll(runState.running ? 400 : 2200);
    }
  }
}

function scheduleBridgePoll(delayMs = 1500) {
  if (bridgePollTimer) clearTimeout(bridgePollTimer);
  bridgePollTimer = setTimeout(pollBridgeOnce, delayMs);
}

// --- Initialization & Message Router ---
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});
  loadSettings().then(() => {
    if (currentSettings.provider === 'local_bridge') scheduleBridgePoll(300);
  });
});

chrome.runtime.onStartup.addListener(() => {
  chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});
  loadSettings().then(() => {
    if (currentSettings.provider === 'local_bridge') scheduleBridgePoll(300);
  });
});

loadSettings().then(() => {
  if (currentSettings.provider === 'local_bridge') scheduleBridgePoll(300);
});

chrome.tabs?.onRemoved?.addListener((closedTabId) => {
  if (runState.running && runState.tabId === closedTabId) {
    runState.aborted = true;
    try { runState.abortController?.abort(); } catch (_) {}
    runState.abortController = null;
    runState.running = false;
    runState.inApiLoop = false;
    runState.tabId = null;
    emitEvent({ kind: 'done', summary: t(currentSettings.language, 'tabClosed'), stopped: true });
    emitEvent({ kind: 'status', running: false });
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.type) return false;

  if (msg.type === 'GET_STATE') {
    loadSettings().then(async (settings) => {
      const tab = await getActiveTab().catch(() => null);
      sendResponse({
        ok: true,
        settings,
        bridgeConnected,
        running: runState.running,
        tokenTotals: runState.tokenTotals,
        tab: tab ? { id: tab.id, url: tab.url, title: tab.title, scriptable: isScriptableUrl(tab.url) } : null,
      });
    });
    return true;
  }

  if (msg.type === 'SAVE_SETTINGS') {
    saveSettings(msg.settings || {})
      .then((settings) => sendResponse({ ok: true, settings, bridgeConnected }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === 'PING_BRIDGE') {
    pollBridgeOnce().then(() => sendResponse({ ok: true, connected: bridgeConnected }));
    return true;
  }

  if (msg.type === 'INSPECT_ACTIVE_TAB') {
    getActiveTab()
      .then((tab) => {
        if (!tab?.id) throw new Error(t(currentSettings.language, 'noActiveTab'));
        return getTabSnapshot(tab.id);
      })
      .then((data) => sendResponse({ ok: true, ...data }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === 'TEST_CURSOR') {
    getActiveTab()
      .then(async (tab) => {
        if (!tab?.id) throw new Error(t(currentSettings.language, 'noActiveTab'));
        await ensureContentScript(tab.id);
        return chrome.tabs.sendMessage(tab.id, { type: 'MOVE_CURSOR_DEMO' });
      })
      .then((res) => sendResponse(res || { ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === 'CLEAR_CHAT') {
    resetSession();
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === 'STOP_AGENT') {
    runState.aborted = true;
    try { runState.abortController?.abort(); } catch (_) {}
    const prevTab = runState.tabId;
    if (prevTab) setTabAgentState(prevTab, false);
    if (!runState.inApiLoop) {
      runState.running = false;
      emitEvent({ kind: 'done', summary: t(currentSettings.language, 'stoppedByUser'), stopped: true });
      emitEvent({ kind: 'status', running: false });
    }
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === 'RUN_TASK') {
    const goal = String(msg.goal || '').trim();
    if (!goal) {
      sendResponse({ ok: false, error: 'Empty task' });
      return false;
    }
    if (runState.running) {
      sendResponse({ ok: false, error: t(currentSettings.language, 'alreadyRunning') });
      return false;
    }

    (async () => {
      await loadSettings();
      const tab = await getActiveTab();
      if (!tab?.id) throw new Error(t(currentSettings.language, 'noActiveTab'));

      if (currentSettings.provider === 'local_bridge') {
        submitBridgeTask(goal, tab.id);
      } else if (sessionState.waitingForUser && sessionState.originalGoal) {
        sessionState.userReplies.push({
          q: sessionState.lastQuestion,
          a: goal,
        });
        sessionState.waitingForUser = false;
        runDirectApiLoop(sessionState.originalGoal, tab.id, true);
      } else {
        sessionState = {
          originalGoal: goal,
          userReplies: [],
          waitingForUser: false,
          lastQuestion: '',
        };
        runDirectApiLoop(goal, tab.id, false);
      }
      sendResponse({ ok: true });
    })().catch((err) => {
      sendResponse({ ok: false, error: err.message });
    });
    return true;
  }

  return false;
});
