export const STORAGE_KEY = 'arcana-desk.v1';

export const DEFAULT_SETTINGS = Object.freeze({
  engine: 'auto',
  baseUrl: '',
  model: '',
  apiKey: '',
  reversalProbability: 0.25
});

const DEFAULT_STORE = Object.freeze({
  version: 1,
  activeSessionId: null,
  sessions: [],
  customSpreads: [],
  spreadOverrides: {},
  settings: { ...DEFAULT_SETTINGS }
});

export function uid(prefix = 'id') {
  if (globalThis.crypto?.randomUUID) return `${prefix}-${crypto.randomUUID()}`;
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

export function clone(value) {
  return typeof structuredClone === 'function'
    ? structuredClone(value)
    : JSON.parse(JSON.stringify(value));
}

function asText(value, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function normalizePosition(position, index) {
  const order = Number(position?.order);
  const x = Number(position?.x);
  const y = Number(position?.y);
  const rotation = Number(position?.rotation);
  return {
    order: Number.isInteger(order) && order > 0 ? order : index + 1,
    label: asText(position?.label, `位置 ${index + 1}`).slice(0, 40) || `位置 ${index + 1}`,
    description: asText(position?.description, '观察这张牌如何回应当前问题。').slice(0, 500),
    readingGuide: asText(position?.readingGuide, '先描述第一印象，再回到问题。').slice(0, 500),
    x: Number.isFinite(x) ? Math.max(0, Math.min(1000, x)) : 500,
    y: Number.isFinite(y) ? Math.max(0, Math.min(700, y)) : 350,
    rotation: rotation === 90 ? 90 : 0
  };
}

export function cloneSpread(spread) {
  const positions = Array.isArray(spread?.positions)
    ? spread.positions.map(normalizePosition)
    : [];
  return {
    id: asText(spread?.id, uid('spread')),
    name: asText(spread?.name, '未命名牌阵').slice(0, 50),
    en: asText(spread?.en).slice(0, 80),
    category: asText(spread?.category, '自定义').slice(0, 30),
    difficulty: asText(spread?.difficulty, '自定义').slice(0, 20),
    cardCount: positions.length,
    description: asText(spread?.description).slice(0, 800),
    readingApproach: asText(spread?.readingApproach).slice(0, 2000),
    useCases: Array.isArray(spread?.useCases)
      ? spread.useCases.filter((item) => typeof item === 'string').slice(0, 8)
      : [],
    stage: { width: 1000, height: 700 },
    connections: Array.isArray(spread?.connections) ? clone(spread.connections) : [],
    positions,
    custom: Boolean(spread?.custom)
  };
}

export function resetSlots(session) {
  const count = session?.spreadSnapshot?.positions?.length || 0;
  session.slots = Array.from({ length: count }, () => null);
  session.interpretation = null;
  return session;
}

function normalizeSlot(raw, index) {
  if (!raw || typeof raw !== 'object' || typeof raw.cardId !== 'string') return null;
  return {
    position: index,
    cardId: raw.cardId,
    reversed: Boolean(raw.reversed),
    source: ['manual', 'random', 'agent'].includes(raw.source) ? raw.source : 'manual',
    locked: Boolean(raw.locked),
    at: asText(raw.at, new Date().toISOString())
  };
}

function normalizeMessage(raw, index) {
  if (!raw || typeof raw !== 'object') return null;
  const role = raw.role === 'assistant' ? 'assistant' : 'user';
  const content = asText(raw.content);
  if (!content) return null;
  return {
    id: asText(raw.id, `message-${index}`),
    role,
    content,
    kind: raw.kind === 'reading' ? 'reading' : 'chat',
    at: asText(raw.at, new Date().toISOString())
  };
}

export function normalizeSession(raw, fallbackSpread) {
  if (!raw || typeof raw !== 'object') return null;
  const spreadSnapshot = raw.spreadSnapshot?.positions
    ? cloneSpread(raw.spreadSnapshot)
    : cloneSpread(fallbackSpread);
  if (!spreadSnapshot.positions.length) return null;
  const now = new Date().toISOString();
  const rawSlots = Array.isArray(raw.slots) ? raw.slots : [];
  const slots = spreadSnapshot.positions.map((_, index) => normalizeSlot(rawSlots[index], index));
  return {
    id: asText(raw.id, uid('session')),
    clientAlias: asText(raw.clientAlias, '新客户').slice(0, 40) || '新客户',
    question: asText(raw.question).slice(0, 220),
    spreadId: spreadSnapshot.id,
    spreadSnapshot,
    status: raw.status === 'done' ? 'done' : 'active',
    drawMode: raw.drawMode === 'agent' ? 'agent' : 'manual',
    slots,
    notes: asText(raw.notes).slice(0, 5000),
    messages: Array.isArray(raw.messages)
      ? raw.messages.map(normalizeMessage).filter(Boolean).slice(-100)
      : [],
    interpretation: raw.interpretation?.text
      ? {
          text: asText(raw.interpretation.text),
          model: asText(raw.interpretation.model, '本地结构化解读'),
          local: Boolean(raw.interpretation.local),
          at: asText(raw.interpretation.at, now)
        }
      : null,
    events: Array.isArray(raw.events) ? raw.events.filter(Boolean).slice(-80) : [],
    createdAt: asText(raw.createdAt, now),
    updatedAt: asText(raw.updatedAt, now)
  };
}

function normalizeCustomSpread(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.positions) || !raw.positions.length) return null;
  return { ...cloneSpread({ ...raw, custom: true }), custom: true };
}

function normalizeSpreadOverride(raw, id) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.positions) || !raw.positions.length) return null;
  const override = cloneSpread({ ...raw, id, custom: false });
  if (!Object.prototype.hasOwnProperty.call(raw, 'readingApproach')) delete override.readingApproach;
  return {
    ...override,
    id,
    custom: false
  };
}

function normalizeSpreadOverrides(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const overrides = {};
  for (const [id, value] of Object.entries(raw).slice(0, 50)) {
    if (!id || id.length > 100 || ['__proto__', 'prototype', 'constructor'].includes(id)) continue;
    const override = normalizeSpreadOverride(value, id);
    if (override) overrides[id] = override;
  }
  return overrides;
}

function normalizeSettings(raw) {
  const probability = Number(raw?.reversalProbability);
  return {
    engine: ['auto', 'local', 'model'].includes(raw?.engine) ? raw.engine : 'auto',
    baseUrl: asText(raw?.baseUrl).slice(0, 300),
    model: asText(raw?.model).slice(0, 120),
    apiKey: asText(raw?.apiKey).slice(0, 500),
    reversalProbability: Number.isFinite(probability) ? Math.max(0, Math.min(1, probability)) : 0.25
  };
}

export function normalizeStore(raw) {
  const sessions = Array.isArray(raw?.sessions)
    ? raw.sessions.map((item) => normalizeSession(item)).filter(Boolean)
    : [];
  const customSpreads = Array.isArray(raw?.customSpreads)
    ? raw.customSpreads.map(normalizeCustomSpread).filter(Boolean)
    : [];
  const spreadOverrides = normalizeSpreadOverrides(raw?.spreadOverrides);
  const activeSessionId = sessions.some((item) => item.id === raw?.activeSessionId)
    ? raw.activeSessionId
    : sessions[0]?.id || null;
  return {
    version: 1,
    activeSessionId,
    sessions,
    customSpreads,
    spreadOverrides,
    settings: normalizeSettings(raw?.settings)
  };
}

export function loadStore() {
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    if (!text) return normalizeStore(DEFAULT_STORE);
    return normalizeStore(JSON.parse(text));
  } catch {
    return normalizeStore(DEFAULT_STORE);
  }
}

export function saveStore(store) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

export function createSession(spread, options = {}) {
  const now = new Date().toISOString();
  const session = normalizeSession({
    id: uid('session'),
    clientAlias: options.clientAlias || '新客户',
    question: options.question || '',
    spreadSnapshot: cloneSpread(spread),
    status: 'active',
    drawMode: 'manual',
    slots: [],
    notes: '',
    messages: [],
    events: [{ id: uid('event'), type: 'created', summary: '创建会话', at: now }],
    createdAt: now,
    updatedAt: now
  }, spread);
  return session;
}

export function touchSession(session) {
  session.updatedAt = new Date().toISOString();
}

export function addEvent(session, type, summary) {
  const event = {
    id: uid('event'),
    type,
    summary: String(summary || '').slice(0, 240),
    at: new Date().toISOString()
  };
  session.events = [...(session.events || []), event].slice(-80);
  return event;
}

export function getActiveSession(store) {
  return store.sessions.find((session) => session.id === store.activeSessionId) || store.sessions[0] || null;
}
