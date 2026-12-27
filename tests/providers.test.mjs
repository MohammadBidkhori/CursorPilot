import test from 'node:test';
import assert from 'node:assert/strict';
import { callLLM } from '../extension/lib/providers.js';

function jsonRes(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('callLLM retries once on transient 503 error', async (t) => {
  const origFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = origFetch; });

  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    if (calls === 1) return jsonRes(503, { error: { message: 'Service Unavailable' } });
    return jsonRes(200, {
      choices: [{ message: { content: '{"action":"done","summary":"Recovered"}' } }],
      usage: { prompt_tokens: 10, completion_tokens: 5 },
    });
  };

  const res = await callLLM({
    settings: { provider: 'openai', apiKey: 'test-key' },
    systemPrompt: 'sys',
    messages: [{ role: 'user', content: 'hi' }],
    retryDelayMs: 5,
  });

  assert.equal(calls, 2);
  assert.match(res.text, /Recovered/);
  assert.equal(res.usage.inputTokens, 10);
});

test('callLLM falls back to text-only when model rejects image input', async (t) => {
  const origFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = origFetch; });

  let calls = 0;
  let secondBody = null;
  globalThis.fetch = async (_url, opts) => {
    calls++;
    if (calls === 1) {
      return jsonRes(400, { error: { message: 'This model does not support image inputs' } });
    }
    secondBody = JSON.parse(opts.body);
    return jsonRes(200, {
      choices: [{ message: { content: '{"action":"done","summary":"Text fallback OK"}' } }],
      usage: { prompt_tokens: 8, completion_tokens: 4 },
    });
  };

  const res = await callLLM({
    settings: { provider: 'custom', apiKey: 'test-key', baseUrl: 'http://localhost:11434/v1' },
    systemPrompt: 'sys',
    messages: [{ role: 'user', content: 'hi' }],
    screenshotDataUrl: 'data:image/jpeg;base64,AAAA',
    retryDelayMs: 5,
  });

  assert.equal(calls, 2);
  assert.equal(res.visionFallback, true);
  assert.equal(typeof secondBody.messages[1].content, 'string');
});

test('callLLM aborts cleanly when signal is already aborted', async (t) => {
  const origFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = origFetch; });

  globalThis.fetch = async (_url, opts) => {
    if (opts.signal?.aborted) {
      const e = new Error('aborted');
      e.name = 'AbortError';
      throw e;
    }
    return jsonRes(200, { choices: [{ message: { content: '{}' } }] });
  };

  const ac = new AbortController();
  ac.abort();

  await assert.rejects(
    () =>
      callLLM({
        settings: { provider: 'openai', apiKey: 'test-key' },
        systemPrompt: 'sys',
        messages: [{ role: 'user', content: 'hi' }],
        signal: ac.signal,
      }),
    (err) => err.name === 'AbortError'
  );
});
