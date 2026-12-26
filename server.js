'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { cards, spreads, cardById } = require('./lib/data');
const { drawCards } = require('./lib/draw');
const { localPlan } = require('./lib/agent');
const { localReading, localChatReply } = require('./lib/local-reading');
const { buildMessages } = require('./lib/prompt');

function loadDotEnv(file = path.join(__dirname, '.env')) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn(`无法读取 .env：${error.message}`);
    return;
  }
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    const [, key, rawValue] = match;
    let value = rawValue.trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, '');
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadDotEnv();

const HOST = '127.0.0.1';
const DEFAULT_PORT = Number(process.env.PORT) || 4173;
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY = 2 * 1024 * 1024;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function respondJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('请求内容过大'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('请求 JSON 格式不正确'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(req, res) {
  const requestUrl = new URL(req.url, 'http://127.0.0.1');
  let pathname;
  try {
    pathname = decodeURIComponent(requestUrl.pathname);
  } catch {
    return respondJson(res, 400, { error: '无效路径' });
  }
  if (pathname === '/') pathname = '/index.html';
  if (pathname === '/favicon.ico') {
    res.writeHead(204);
    return res.end();
  }
  const target = path.resolve(PUBLIC_DIR, `.${pathname}`);
  if (target !== PUBLIC_DIR && !target.startsWith(`${PUBLIC_DIR}${path.sep}`)) {
    return respondJson(res, 403, { error: '禁止访问' });
  }
  fs.stat(target, (error, stat) => {
    if (error || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    fs.createReadStream(target).pipe(res);
  });
}

function resolveModelConfig(input = {}) {
  const engine = ['auto', 'local', 'model'].includes(input.engine) ? input.engine : 'auto';
  const allowModel = engine !== 'local';
  const deepseek = allowModel && Boolean(process.env.DEEPSEEK_API_KEY);
  const apiKey = String(input.apiKey || process.env.OPENAI_API_KEY || process.env.DEEPSEEK_API_KEY || '').trim();
  const baseUrl = String(
    input.baseUrl ||
    process.env.OPENAI_BASE_URL ||
    (deepseek ? 'https://api.deepseek.com' : 'https://api.openai.com/v1')
  ).replace(/\/+$/, '');
  const model = String(
    input.model ||
    process.env.OPENAI_MODEL ||
    process.env.DEEPSEEK_MODEL ||
    (deepseek ? 'deepseek-chat' : 'gpt-4o-mini')
  ).trim();
  const isLocal = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(baseUrl);
  return {
    engine,
    apiKey: allowModel ? apiKey : '',
    baseUrl,
    model,
    isLocal,
    enabled: allowModel && Boolean(apiKey || isLocal)
  };
}

function completionUrl(baseUrl) {
  if (/\/chat\/completions$/i.test(baseUrl)) return baseUrl;
  return `${baseUrl}/chat/completions`;
}

function redact(text, key) {
  let value = String(text || '');
  if (key) value = value.split(key).join('[已隐藏]');
  return value.slice(0, 1200);
}

function friendlyError(status, detail) {
  if (status === 401 || status === 403) return 'API Key 无效或权限不足，请检查模型设置。';
  if (status === 404) return '模型名称或接口地址不存在，请检查 Base URL 与模型名。';
  if (status === 429) return '模型请求过于频繁或余额不足，请稍后再试。';
  if (status >= 500) return '模型服务暂时不可用，请稍后再试或更换服务商。';
  return `模型请求失败：${detail || '接口返回未知错误'}`;
}

function writeSse(res, event, data) {
  if (res.writableEnded || res.destroyed) return false;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  return true;
}

function beginSse(res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.flushHeaders?.();
}

async function streamLocalText(res, text, meta) {
  beginSse(res);
  writeSse(res, 'meta', { ...meta, local: true });
  const chunkSize = 4;
  for (let index = 0; index < text.length; index += chunkSize) {
    if (res.destroyed || res.writableEnded) return;
    writeSse(res, 'delta', { text: text.slice(index, index + chunkSize) });
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  writeSse(res, 'done', { text });
  res.end();
}

async function streamUpstream(req, res, config, messages, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90000);
  let clientClosed = false;
  const fallbackToLocal = async (reason) => {
    if (!options.fallbackText || res.headersSent) return false;
    await streamLocalText(res, options.fallbackText, {
      ...(options.fallbackMeta || {}),
      model: '本地结构化解读',
      provider: 'local',
      local: true,
      fallback: true,
      note: reason
    });
    return true;
  };
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
      controller.abort();
    }
  });
  try {
    const response = await fetch(completionUrl(config.baseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {})
      },
      body: JSON.stringify({
        model: config.model,
        messages,
        stream: true,
        temperature: 0.7
      }),
      signal: controller.signal
    });
    if (!response.ok) {
      const detail = redact(await response.text().catch(() => ''), config.apiKey);
      const reason = friendlyError(response.status, detail);
      if (await fallbackToLocal(reason)) return;
      beginSse(res);
      writeSse(res, 'error', { message: reason, status: response.status });
      return res.end();
    }
    beginSse(res);
    writeSse(res, 'meta', { model: config.model, provider: config.baseUrl, local: false });
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';
    for await (const chunk of response.body) {
      if (clientClosed) break;
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const parsed = JSON.parse(payload);
          if (parsed.error?.message) {
            writeSse(res, 'error', { message: friendlyError(parsed.error.code, redact(parsed.error.message, config.apiKey)) });
            continue;
          }
          const delta = parsed.choices?.[0]?.delta?.content;
          if (delta) {
            fullText += delta;
            writeSse(res, 'delta', { text: delta });
          }
        } catch {
          // Ignore malformed keepalive lines from incompatible providers.
        }
      }
    }
    if (!clientClosed) {
      writeSse(res, 'done', { text: fullText });
      res.end();
    }
  } catch (error) {
    if (!clientClosed) {
      const aborted = error.name === 'AbortError';
      const reason = aborted
        ? '模型响应超时或已停止，请检查网络后重试。'
        : `无法连接模型服务：${redact(error.message, config.apiKey)}`;
      if (await fallbackToLocal(reason)) return;
      if (!res.headersSent) beginSse(res);
      writeSse(res, 'error', {
        message: reason
      });
      res.end();
    }
  } finally {
    clearTimeout(timeout);
  }
}

async function callModelOnce(config, messages) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  try {
    const response = await fetch(completionUrl(config.baseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {})
      },
      body: JSON.stringify({ model: config.model, messages, stream: false, temperature: 0.2 }),
      signal: controller.signal
    });
    const text = await response.text();
    if (!response.ok) throw new Error(friendlyError(response.status, redact(text, config.apiKey)));
    const parsed = JSON.parse(text);
    return parsed.choices?.[0]?.message?.content || '';
  } finally {
    clearTimeout(timeout);
  }
}

async function handleApi(req, res, pathname) {
  if (req.method === 'GET' && pathname === '/api/health') {
    return respondJson(res, 200, { ok: true, cards: cards.length, spreads: spreads.length, uptime: process.uptime() });
  }
  if (req.method === 'GET' && pathname === '/api/status') {
    const config = resolveModelConfig({});
    return respondJson(res, 200, {
      ok: true,
      engine: config.engine,
      modelConfigured: Boolean(config.apiKey),
      localProviderAvailable: config.isLocal,
      model: config.model,
      baseUrl: config.baseUrl,
      node: process.version
    });
  }
  if (req.method === 'GET' && pathname === '/api/cards') {
    return respondJson(res, 200, { cards });
  }
  if (req.method === 'GET' && pathname === '/api/spreads') {
    return respondJson(res, 200, { spreads });
  }
  if (req.method !== 'POST') {
    return respondJson(res, 404, { error: '接口不存在' });
  }

  const body = await readBody(req);

  if (pathname === '/api/draw') {
    const count = Number(body.count);
    const excludeIds = Array.isArray(body.excludeIds) ? body.excludeIds.filter((id) => typeof id === 'string') : [];
    const reversalProbability = Number.isFinite(Number(body.reversalProbability))
      ? Math.max(0, Math.min(1, Number(body.reversalProbability)))
      : 0.25;
    try {
      const drawn = drawCards(cards, { count, excludeIds, reversalProbability });
      return respondJson(res, 200, { cards: drawn });
    } catch (error) {
      return respondJson(res, 400, { error: error.message });
    }
  }

  if (pathname === '/api/agent/plan') {
    return respondJson(res, 200, localPlan(body.question));
  }

  if (pathname === '/api/test') {
    const config = resolveModelConfig(body.config);
    if (!config.enabled) {
      return respondJson(res, 400, { ok: false, error: '尚未配置 API Key。Ollama 本地地址可直接使用。' });
    }
    try {
      const reply = await callModelOnce(config, [
        { role: 'system', content: '只回复：连接成功' },
        { role: 'user', content: '测试连接' }
      ]);
      return respondJson(res, 200, { ok: true, model: config.model, reply: reply.slice(0, 80) });
    } catch (error) {
      return respondJson(res, 502, { ok: false, error: error.message });
    }
  }

  if (pathname === '/api/interpret') {
    const config = resolveModelConfig(body.config);
    const mode = body.mode === 'chat' ? 'chat' : 'reading';
    const context = body.context && typeof body.context === 'object' ? body.context : {};
    const meta = { model: config.enabled ? config.model : '本地结构化解读', provider: config.enabled ? config.baseUrl : 'local' };
    const localText = mode === 'chat'
      ? localChatReply(context, cardById, body.message)
      : localReading(context, cardById);
    if (!config.enabled) {
      if (config.engine === 'model') {
        beginSse(res);
        writeSse(res, 'error', { message: '已选择模型解读，但尚未配置可用的 API Key 或本地模型地址。请打开“模型”设置，或切换到自动 / 本地模式。' });
        return res.end();
      }
      beginSse(res);
      writeSse(res, 'meta', { ...meta, local: true });
      const text = localText;
      const chunkSize = 4;
      for (let index = 0; index < text.length; index += chunkSize) {
        if (res.destroyed || res.writableEnded) return;
        writeSse(res, 'delta', { text: text.slice(index, index + chunkSize) });
        await new Promise((resolve) => setTimeout(resolve, 9));
      }
      writeSse(res, 'done', { text });
      return res.end();
    }
    const { messages } = buildMessages(context, mode, body.message, cardById);
    return streamUpstream(req, res, config, messages, {
      fallbackText: config.engine === 'auto' ? localText : '',
      fallbackMeta: meta
    });
  }

  return respondJson(res, 404, { error: '接口不存在' });
}

function createServer() {
  return http.createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
      if (pathname.startsWith('/api/')) return await handleApi(req, res, pathname);
      if (req.method !== 'GET' && req.method !== 'HEAD') return respondJson(res, 405, { error: 'Method not allowed' });
      return serveStatic(req, res);
    } catch (error) {
      if (res.headersSent) {
        if (!res.writableEnded) res.end();
        return;
      }
      const status = error.statusCode || 500;
      respondJson(res, status, { error: status >= 500 ? '服务暂时不可用' : error.message });
    }
  });
}

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      const child = spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true });
      child.unref();
    } else if (process.platform === 'darwin') {
      const child = spawn('open', [url], { detached: true, stdio: 'ignore' });
      child.unref();
    } else {
      const child = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
      child.unref();
    }
  } catch {
    console.log(`请手动打开：${url}`);
  }
}

function start(port = DEFAULT_PORT, attempt = 0) {
  const server = createServer();
  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE' && attempt < 10) {
      start(port + 1, attempt + 1);
      return;
    }
    console.error('服务启动失败：', error.message);
    process.exitCode = 1;
  });
  server.listen(port, HOST, () => {
    const url = `http://${HOST}:${port}`;
    console.log('');
    console.log('  ARCANA DESK · 塔罗师牌阵工作台');
    console.log(`  已启动：${url}`);
    console.log('  按 Ctrl+C 停止服务');
    console.log('');
    if (!process.argv.includes('--no-open')) {
      setTimeout(() => openBrowser(url), 500);
    }
  });
  const shutdown = () => server.close(() => process.exit(0));
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  return server;
}

if (require.main === module) {
  const portArgIndex = process.argv.indexOf('--port');
  const port = portArgIndex >= 0 ? Number(process.argv[portArgIndex + 1]) : DEFAULT_PORT;
  start(Number.isFinite(port) ? port : DEFAULT_PORT);
}

module.exports = { createServer, start, resolveModelConfig };
