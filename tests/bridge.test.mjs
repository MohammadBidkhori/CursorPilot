import test from 'node:test';
import assert from 'node:assert/strict';
import { createBridgeServer } from '../bridge/server.mjs';

test('bridge server handles health, task submission, and command/result round-trip', async (t) => {
  const { server } = createBridgeServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  t.after(() => new Promise((resolve) => server.close(resolve)));

  // 1. Health check
  const health = await fetch(`${base}/health`).then((r) => r.json());
  assert.equal(health.ok, true);
  assert.equal(health.extConnected, false);

  // 2. Extension submits task
  const taskRes = await fetch(`${base}/ext/task`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      task: 'Click the login button',
      tab: { id: 1, url: 'https://example.com', title: 'Example' },
      compactSnapshot: 'URL: https://example.com\nELEMENTS (1):\n[1] button "Login"',
      estTokens: 16,
    }),
  }).then((r) => r.json());
  assert.equal(taskRes.ok, true);
  assert.ok(taskRes.taskId);

  // 3. Agent reads state
  const state = await fetch(`${base}/agent/state`).then((r) => r.json());
  assert.equal(state.extConnected, true);
  assert.equal(state.tasks.length, 1);
  assert.equal(state.tasks[0].task, 'Click the login button');

  // 4. Agent sends command while extension polls and posts result
  const cmdPromise = fetch(`${base}/agent/command`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'action',
      action: { action: 'click', id: 1, thought: 'Clicking login' },
      timeoutMs: 5000,
    }),
  }).then((r) => r.json());

  // Wait briefly for command to be queued
  await new Promise((r) => setTimeout(r, 40));

  const poll = await fetch(`${base}/ext/poll`).then((r) => r.json());
  assert.equal(poll.ok, true);
  assert.equal(poll.command.type, 'action');
  assert.equal(poll.command.action.id, 1);

  const postResult = await fetch(`${base}/ext/result`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: poll.command.id,
      ok: true,
      result: { ok: true, note: 'Clicked [1]' },
      compactSnapshot: 'URL: https://example.com/dashboard',
    }),
  }).then((r) => r.json());
  assert.equal(postResult.ok, true);

  const cmdResult = await cmdPromise;
  assert.equal(cmdResult.ok, true);
  assert.equal(cmdResult.result.result.note, 'Clicked [1]');
});
