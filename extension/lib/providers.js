export const DEFAULT_MODELS = {
  gemini: 'gemini-2.5-flash',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-latest',
  custom: 'gpt-4o-mini',
};

const TRANSIENT_STATUSES = new Set([429, 500, 502, 503, 504]);
const VISION_ERROR_RE = /image|vision|multimodal|media|inline.?data|image_url|content.?type/i;

function stripDataUrlPrefix(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
}

function makeCombinedSignal(externalSignal, timeoutMs = 45000) {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    const err = new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s`);
    err.name = 'TimeoutError';
    controller.abort(err);
  }, timeoutMs);

  const onExternalAbort = () => {
    const err = new Error('Request aborted by user');
    err.name = 'AbortError';
    controller.abort(err);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      onExternalAbort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    wasTimedOut: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    },
  };
}

function makeHttpError(status, message) {
  const err = new Error(message || `API error (${status})`);
  err.status = status;
  return err;
}

async function fetchJsonWithTimeout(url, options, externalSignal, timeoutMs = 45000) {
  const { signal, wasTimedOut, cleanup } = makeCombinedSignal(externalSignal, timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal });
    const data = await res.json().catch(() => ({}));
    return { res, data };
  } catch (err) {
    if (externalSignal?.aborted) {
      const abortErr = new Error('Request aborted by user');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    if (wasTimedOut()) {
      const timeoutErr = new Error(`API request timed out after ${Math.round(timeoutMs / 1000)}s`);
      timeoutErr.name = 'TimeoutError';
      throw timeoutErr;
    }
    throw err;
  } finally {
    cleanup();
  }
}

async function callGemini({ settings, systemPrompt, messages, screenshotDataUrl, signal, timeoutMs }) {
  const model = (settings.model || DEFAULT_MODELS.gemini).trim();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(settings.apiKey)}`;

  const contents = messages.map((m, idx) => {
    const parts = [{ text: m.content }];
    if (screenshotDataUrl && idx === messages.length - 1 && m.role === 'user') {
      const img = stripDataUrlPrefix(screenshotDataUrl);
      if (img) {
        parts.push({
          inlineData: {
            mimeType: img.mimeType,
            data: img.base64,
          },
        });
      }
    }
    return {
      role: m.role === 'assistant' ? 'model' : 'user',
      parts,
    };
  });

  const { res, data } = await fetchJsonWithTimeout(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
    },
    signal,
    timeoutMs
  );

  if (!res.ok) {
    throw makeHttpError(res.status, data?.error?.message || `Gemini API error (${res.status})`);
  }

  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const usage = {
    inputTokens: data?.usageMetadata?.promptTokenCount || 0,
    outputTokens: data?.usageMetadata?.candidatesTokenCount || 0,
  };
  return { text, usage };
}

async function callOpenAICompatible({ settings, systemPrompt, messages, screenshotDataUrl, isCustom, signal, timeoutMs }) {
  const defaultBase = 'https://api.openai.com/v1';
  const baseUrl = (settings.baseUrl || defaultBase).trim().replace(/\/+$/, '');
  const model = (settings.model || (isCustom ? DEFAULT_MODELS.custom : DEFAULT_MODELS.openai)).trim();
  const url = `${baseUrl}/chat/completions`;

  const formattedMessages = [
    { role: 'system', content: systemPrompt },
    ...messages.map((m, idx) => {
      if (screenshotDataUrl && idx === messages.length - 1 && m.role === 'user') {
        return {
          role: m.role,
          content: [
            { type: 'text', text: m.content },
            { type: 'image_url', image_url: { url: screenshotDataUrl, detail: 'low' } },
          ],
        };
      }
      return { role: m.role, content: m.content };
    }),
  ];

  const body = {
    model,
    messages: formattedMessages,
    temperature: 0.1,
  };

  if (!isCustom) {
    body.response_format = { type: 'json_object' };
  }

  const headers = { 'Content-Type': 'application/json' };
  if (settings.apiKey) {
    headers.Authorization = `Bearer ${settings.apiKey}`;
  }

  const { res, data } = await fetchJsonWithTimeout(
    url,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    },
    signal,
    timeoutMs
  );

  if (!res.ok) {
    throw makeHttpError(res.status, data?.error?.message || `API error (${res.status})`);
  }

  const text = data?.choices?.[0]?.message?.content || '';
  const usage = {
    inputTokens: data?.usage?.prompt_tokens || 0,
    outputTokens: data?.usage?.completion_tokens || 0,
  };
  return { text, usage };
}

async function callAnthropic({ settings, systemPrompt, messages, screenshotDataUrl, signal, timeoutMs }) {
  const model = (settings.model || DEFAULT_MODELS.anthropic).trim();
  const url = 'https://api.anthropic.com/v1/messages';

  const formattedMessages = messages.map((m, idx) => {
    if (screenshotDataUrl && idx === messages.length - 1 && m.role === 'user') {
      const img = stripDataUrlPrefix(screenshotDataUrl);
      const content = [{ type: 'text', text: m.content }];
      if (img) {
        content.unshift({
          type: 'image',
          source: {
            type: 'base64',
            media_type: img.mimeType,
            data: img.base64,
          },
        });
      }
      return { role: m.role, content };
    }
    return { role: m.role, content: m.content };
  });

  const { res, data } = await fetchJsonWithTimeout(
    url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': settings.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        max_tokens: 1024,
        temperature: 0.1,
        system: [
          {
            type: 'text',
            text: systemPrompt,
            cache_control: { type: 'ephemeral' },
          },
        ],
        messages: formattedMessages,
      }),
    },
    signal,
    timeoutMs
  );

  if (!res.ok) {
    throw makeHttpError(res.status, data?.error?.message || `Anthropic API error (${res.status})`);
  }

  const textBlock = (data?.content || []).find((b) => b.type === 'text');
  const text = textBlock?.text || '';
  const usage = {
    inputTokens: data?.usage?.input_tokens || 0,
    outputTokens: data?.usage?.output_tokens || 0,
  };
  return { text, usage };
}

function invokeProvider(opts) {
  switch (opts.settings.provider) {
    case 'gemini':
      return callGemini(opts);
    case 'openai':
      return callOpenAICompatible({ ...opts, isCustom: false });
    case 'custom':
      return callOpenAICompatible({ ...opts, isCustom: true });
    case 'anthropic':
      return callAnthropic(opts);
    default:
      throw new Error(`Unsupported LLM provider: ${opts.settings.provider}`);
  }
}

export async function callLLM({
  settings,
  systemPrompt,
  messages,
  screenshotDataUrl = null,
  signal = null,
  timeoutMs = 45000,
  retryDelayMs = 1000,
}) {
  const provider = settings.provider;
  if (provider !== 'custom' && !settings.apiKey) {
    throw new Error('Missing API key');
  }

  const runOnce = (img) =>
    invokeProvider({ settings, systemPrompt, messages, screenshotDataUrl: img, signal, timeoutMs });

  try {
    return await runOnce(screenshotDataUrl);
  } catch (err) {
    if (err.name === 'AbortError' || signal?.aborted) {
      throw err;
    }

    // Automatic text-only fallback if a model rejects image inputs
    if (
      screenshotDataUrl &&
      (err.status === 400 || err.status === 422) &&
      VISION_ERROR_RE.test(err.message || '')
    ) {
      const res = await runOnce(null);
      return { ...res, visionFallback: true };
    }

    // One automatic retry on transient HTTP errors (429 / 5xx)
    if (TRANSIENT_STATUSES.has(err.status)) {
      await new Promise((r) => setTimeout(r, retryDelayMs));
      if (signal?.aborted) {
        const abortErr = new Error('Request aborted by user');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      return runOnce(screenshotDataUrl);
    }

    throw err;
  }
}
