import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS,
  normalizeVisionMode,
  formatCompactSnapshot,
  computeSnapshotDiff,
  estimateTokens,
  buildAgentMessages,
  parseAgentAction,
  parseAgentResponse,
} from '../extension/lib/protocol.js';

test('formatCompactSnapshot produces symbolic ultra-low-token representation', () => {
  const snapshot = {
    url: 'https://example.com/search',
    title: 'Example Search Page',
    scroll: { x: 0, y: 0, maxY: 500, vw: 1280, vh: 720 },
    headings: [{ tag: 'h1', text: 'Search the web' }],
    elements: [
      { id: 1, tag: 'input', type: 'search', placeholder: 'Search here', name: 'q' },
      { id: 2, tag: 'button', text: 'Search', disabled: false },
      { id: 3, tag: 'a', text: 'Login', href: '/login' },
      { id: 4, tag: 'a', text: 'Login', href: '/login' }, // duplicate link should be deduped
      { id: 5, tag: 'select', name: 'lang', options: ['fa', 'en'] },
    ],
    textExcerpt: 'Welcome to the example search page.',
  };

  const text = formatCompactSnapshot(snapshot);
  assert.match(text, /U: https:\/\/example\.com\/search/);
  assert.match(text, /E\(4\):/);
  assert.match(text, /\[1\] I\(search\) ph="Search here"/);
  assert.match(text, /\[2\] B "Search"/);
  assert.match(text, /\[3\] L "Login" ->\/login/);
  assert.match(text, /\[5\] S n=lang \[fa\|en\]/);
  assert.ok(estimateTokens(text) > 0 && estimateTokens(text) < 120);
});

test('computeSnapshotDiff returns compact delta on same URL and full snapshot on navigation', () => {
  const baseElements = Array.from({ length: 20 }, (_, i) => ({
    id: i + 1,
    tag: i === 0 ? 'input' : 'a',
    type: i === 0 ? 'text' : undefined,
    placeholder: i === 0 ? 'Email' : undefined,
    text: i === 0 ? undefined : `Item ${i}`,
    href: i === 0 ? undefined : `/item/${i}`,
  }));

  const prev = {
    url: 'https://example.com/form',
    title: 'Form',
    scroll: { x: 0, y: 0, maxY: 600 },
    elements: baseElements,
    textExcerpt: 'Long intro text repeated across steps.',
  };

  const currSameUrl = {
    ...prev,
    elements: baseElements.map((el) =>
      el.id === 1 ? { ...el, value: 'ali@example.com' } : el
    ),
  };

  const delta = computeSnapshotDiff(prev, currSameUrl);
  assert.equal(delta.isDelta, true);
  assert.match(delta.text, /U: \(same\)/);
  assert.match(delta.text, /CHANGED\(1\):/);
  assert.match(delta.text, /v="ali@example\.com"/);
  assert.ok(delta.savedTokens > 0);

  const currNewUrl = { ...currSameUrl, url: 'https://example.com/success' };
  const full = computeSnapshotDiff(prev, currNewUrl);
  assert.equal(full.isDelta, false);
  assert.match(full.text, /U: https:\/\/example\.com\/success/);
});

test('buildAgentMessages includes compact userReplies and step history', () => {
  const history = [
    { step: 1, action: 'click', id: 2, ok: true, note: 'Clicked [2]' },
    { step: 2, action: 'type', id: 1, ok: true, note: 'Typed "hello"' },
  ];
  const msgs = buildAgentMessages(
    'ثبت نام ارشد',
    history,
    'U: https://sanjesh.org\nE(0):',
    [{ q: 'شماره موبایل؟', a: '09035711361' }]
  );
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].role, 'user');
  assert.match(msgs[0].content, /GOAL: ثبت نام ارشد/);
  assert.match(msgs[0].content, /USER_REPLIES:/);
  assert.match(msgs[0].content, /Q: شماره موبایل؟/);
  assert.match(msgs[0].content, /A: 09035711361/);
  assert.match(msgs[0].content, /1:click #2 \[OK\]/);
  assert.match(msgs[0].content, /2:type #1 \[OK\]/);
  assert.match(msgs[0].content, /PAGE:/);
  assert.doesNotMatch(msgs[0].content, /EXTRACTED_TEXT:/);

  const withExtract = buildAgentMessages(
    'Describe page',
    [{ step: 1, action: 'extract', ok: true, note: 'Extracted 120 chars' }],
    'U: (same)',
    [],
    'Latest feed post about AI browser agents and ultra-low-token DOM extraction.'
  );
  assert.match(withExtract[0].content, /EXTRACTED_TEXT:/);
  assert.match(withExtract[0].content, /ultra-low-token DOM extraction\./);
});

test('parseAgentResponse handles batched actions, single actions, multi-JSON, and ask_user', () => {
  const batched = parseAgentResponse(
    JSON.stringify({
      thought: 'Fill login form and submit',
      actions: [
        { action: 'type', id: 1, text: 'user@example.com' },
        { action: 'type', id: 2, text: 'secret' },
        { action: 'click', id: 3 },
      ],
    })
  );
  assert.equal(batched.thought, 'Fill login form and submit');
  assert.equal(batched.actions.length, 3);
  assert.equal(batched.actions[0].action, 'type');
  assert.equal(batched.actions[2].action, 'click');

  const raw = parseAgentAction('{"action":"click","id":5,"thought":"Click submit"}');
  assert.equal(raw.action, 'click');
  assert.equal(raw.id, 5);

  const fenced = parseAgentAction('```json\n{"action":"done","summary":"All set"}\n```');
  assert.equal(fenced.action, 'done');
  assert.equal(fenced.summary, 'All set');

  const multiple = parseAgentAction(
    '{"action":"type","id":1,"text":"hello","thought":"Type query"}\n\n{"action":"click","id":2,"thought":"Submit"}'
  );
  assert.equal(multiple.action, 'type');
  assert.equal(multiple.id, 1);

  const trailing = parseAgentAction('{"action":"click","id":3,"thought":"Open } link"} done!');
  assert.equal(trailing.action, 'click');
  assert.equal(trailing.id, 3);
  assert.equal(trailing.thought, 'Open } link');

  const arr = parseAgentResponse('[{"action":"wait","ms":500},{"action":"done","summary":"ok"}]');
  assert.equal(arr.actions.length, 2);
  assert.equal(arr.actions[0].action, 'wait');

  const ask = parseAgentAction('{"action":"ask_user","question":"کد ملی را وارد کنید","thought":"Need ID"}');
  assert.equal(ask.action, 'ask_user');
  assert.equal(ask.question, 'کد ملی را وارد کنید');

  // Nested action object regressions (caused Unsupported action: "[object Object]")
  const nestedAction = parseAgentAction('{"thought":"Clicking submit","action":{"action":"click","id":5}}');
  assert.equal(nestedAction.action, 'click');
  assert.equal(nestedAction.id, 5);
  assert.equal(nestedAction.thought, 'Clicking submit');

  const nestedType = parseAgentAction('{"thought":"Go to sanjesh","action":{"type":"navigate","url":"https://sanjesh.org"}}');
  assert.equal(nestedType.action, 'navigate');
  assert.equal(nestedType.url, 'https://sanjesh.org');

  const nestedKeyed = parseAgentAction('{"thought":"Open link","action":{"click":{"id":4}}}');
  assert.equal(nestedKeyed.action, 'click');
  assert.equal(nestedKeyed.id, 4);

  const flatType = parseAgentAction('{"thought":"Scroll down","type":"scroll","direction":"down"}');
  assert.equal(flatType.action, 'scroll');
  assert.equal(flatType.direction, 'down');

  const see = parseAgentAction('{"thought":"Check modal layout","action":"see_screen"}');
  assert.equal(see.action, 'see_screen');

  assert.throws(() => parseAgentAction('not json at all'));
  assert.throws(() => parseAgentAction('{"action":"rm_rf"}'));
});

test('normalizeVisionMode defaults to smart and migrates legacy booleans', () => {
  assert.equal(DEFAULT_SETTINGS.visionMode, 'smart');
  assert.equal(normalizeVisionMode('smart'), 'smart');
  assert.equal(normalizeVisionMode('off'), 'off');
  assert.equal(normalizeVisionMode('always'), 'always');
  assert.equal(normalizeVisionMode(true), 'always');
  assert.equal(normalizeVisionMode(false), 'off');
  assert.equal(normalizeVisionMode(undefined), 'smart');
});

test('computeSnapshotDiff tracks identical Like buttons by stable ID and aria-pressed state', () => {
  const prev = {
    url: 'https://www.linkedin.com/feed/',
    scroll: { x: 0, y: 0, maxY: 2000 },
    elements: [
      { id: 37, tag: 'button', text: 'Like' },
      { id: 57, tag: 'button', text: 'Like' },
      { id: 73, tag: 'button', text: 'Like' },
    ],
  };

  const curr = {
    ...prev,
    elements: [
      { id: 37, tag: 'button', text: 'Like', pressed: true },
      { id: 57, tag: 'button', text: 'Like' },
      { id: 73, tag: 'button', text: 'Like' },
    ],
  };

  const compact = formatCompactSnapshot(curr);
  assert.match(compact, /\[37\] B "Like" ✓/);
  assert.doesNotMatch(compact, /\[57\] B "Like" ✓/);

  const delta = computeSnapshotDiff(prev, curr);
  assert.equal(delta.isDelta, true);
  assert.match(delta.text, /CHANGED\(1\):/);
  assert.match(delta.text, /\[37\] B "Like" ✓/);

  // Significant scroll must force a full snapshot with fresh viewport text
  const scrolled = {
    ...curr,
    scroll: { x: 0, y: 650, maxY: 2000 },
    textExcerpt: 'English post about building AI agents in Chrome.',
  };
  const afterScroll = computeSnapshotDiff(curr, scrolled);
  assert.equal(afterScroll.isDelta, false);
  assert.match(afterScroll.text, /TXT: English post about building AI agents in Chrome\./);

  // forceFull option must override delta
  const forced = computeSnapshotDiff(prev, curr, { forceFull: true });
  assert.equal(forced.isDelta, false);
});

test('parseAgentResponse recovers tool/args, inferred done/ask_user, and shorthand actions', () => {
  const toolCall = parseAgentResponse('{"thought":"Open post","tool":"click","args":{"id":9}}');
  assert.equal(toolCall.actions[0].action, 'click');
  assert.equal(toolCall.actions[0].id, 9);

  const inferredDone = parseAgentResponse('{"thought":"All done","summary":"Left 2 comments"}');
  assert.equal(inferredDone.actions[0].action, 'done');
  assert.equal(inferredDone.actions[0].summary, 'Left 2 comments');

  const inferredAsk = parseAgentResponse('{"thought":"Need info","question":"What should I write?"}');
  assert.equal(inferredAsk.actions[0].action, 'ask_user');
  assert.equal(inferredAsk.actions[0].question, 'What should I write?');

  const shorthand = parseAgentResponse('{"scroll":{"direction":"down"}}');
  assert.equal(shorthand.actions[0].action, 'scroll');
  assert.equal(shorthand.actions[0].direction, 'down');
});
