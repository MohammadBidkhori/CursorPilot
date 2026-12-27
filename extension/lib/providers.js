export const DEFAULT_MODELS = {
  gemini: 'gemini-2.5-flash',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-latest',
  custom: 'gpt-4o-mini',
};

function stripDataUrlPrefix(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
}

async function callGemini({ settings, systemPrompt, messages, screenshotDataUrl }) {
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

  const res = await fetch(url, {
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
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `Gemini API error (${res.status})`);
  }

  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const usage = {
    inputTokens: data?.usageMetadata?.promptTokenCount || 0,
    outputTokens: data?.usageMetadata?.candidatesTokenCount || 0,
  };
  return { text, usage };
}

async function callOpenAICompatible({ settings, systemPrompt, messages, screenshotDataUrl, isCustom }) {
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

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `API error (${res.status})`);
  }

  const text = data?.choices?.[0]?.message?.content || '';
  const usage = {
    inputTokens: data?.usage?.prompt_tokens || 0,
    outputTokens: data?.usage?.completion_tokens || 0,
  };
  return { text, usage };
}

async function callAnthropic({ settings, systemPrompt, messages, screenshotDataUrl }) {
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

  const res = await fetch(url, {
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
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `Anthropic API error (${res.status})`);
  }

  const textBlock = (data?.content || []).find((b) => b.type === 'text');
  const text = textBlock?.text || '';
  const usage = {
    inputTokens: data?.usage?.input_tokens || 0,
    outputTokens: data?.usage?.output_tokens || 0,
  };
  return { text, usage };
}

export async function callLLM({ settings, systemPrompt, messages, screenshotDataUrl = null }) {
  const provider = settings.provider;
  if (provider !== 'custom' && !settings.apiKey) {
    throw new Error('Missing API key');
  }

  switch (provider) {
    case 'gemini':
      return callGemini({ settings, systemPrompt, messages, screenshotDataUrl });
    case 'openai':
      return callOpenAICompatible({ settings, systemPrompt, messages, screenshotDataUrl, isCustom: false });
    case 'custom':
      return callOpenAICompatible({ settings, systemPrompt, messages, screenshotDataUrl, isCustom: true });
    case 'anthropic':
      return callAnthropic({ settings, systemPrompt, messages, screenshotDataUrl });
    default:
      throw new Error(`Unsupported LLM provider: ${provider}`);
  }
}
