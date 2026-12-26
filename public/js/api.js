const JSON_HEADERS = { 'Content-Type': 'application/json' };

async function parseError(response) {
  try {
    const payload = await response.json();
    return payload.error || payload.message || `请求失败（${response.status}）`;
  } catch {
    return `请求失败（${response.status}）`;
  }
}

export async function requestJson(url, options = {}) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(await parseError(response));
  return response.json();
}

export function getCards() {
  return requestJson('/api/cards');
}

export function getSpreads() {
  return requestJson('/api/spreads');
}

export function getStatus() {
  return requestJson('/api/status');
}

export function drawCards(count, excludeIds = [], reversalProbability = 0.25) {
  return requestJson('/api/draw', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ count, excludeIds, reversalProbability })
  });
}

export function planAgent(question) {
  return requestJson('/api/agent/plan', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ question })
  });
}

export function testModel(config) {
  return requestJson('/api/test', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ config })
  });
}

function dispatchEvent(block, handlers) {
  let event = 'message';
  const dataLines = [];
  for (const rawLine of block.split(/\r?\n/)) {
    if (rawLine.startsWith('event:')) event = rawLine.slice(6).trim();
    if (rawLine.startsWith('data:')) dataLines.push(rawLine.slice(5).trim());
  }
  if (!dataLines.length) return;
  let payload;
  try {
    payload = JSON.parse(dataLines.join('\n'));
  } catch {
    return;
  }
  if (event === 'meta') handlers.onMeta?.(payload);
  if (event === 'delta') handlers.onDelta?.(payload.text || '');
  if (event === 'done') handlers.onDone?.(payload);
  if (event === 'error') handlers.onError?.(payload);
}

export async function streamInterpret({ config, mode = 'reading', message = '', context, signal, ...handlers }) {
  const response = await fetch('/api/interpret', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ config, mode, message, context }),
    signal
  });
  if (!response.ok) throw new Error(await parseError(response));
  if (!response.body) throw new Error('浏览器无法读取流式响应');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let streamError = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop() || '';
    for (const block of blocks) {
      dispatchEvent(block, {
        onMeta: handlers.onMeta,
        onDone: handlers.onDone,
        onError: (payload) => {
          streamError = new Error(payload.message || '模型返回错误');
          handlers.onError?.(payload);
        },
        onDelta: (text) => {
          fullText += text;
          handlers.onDelta?.(text);
        }
      });
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) {
    dispatchEvent(buffer, {
      onMeta: handlers.onMeta,
      onDone: handlers.onDone,
      onError: (payload) => {
        streamError = new Error(payload.message || '模型返回错误');
        handlers.onError?.(payload);
      },
      onDelta: (text) => {
        fullText += text;
        handlers.onDelta?.(text);
      }
    });
  }
  if (streamError) throw streamError;
  return fullText;
}
