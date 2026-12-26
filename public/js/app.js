import {
  getCards,
  getSpreads,
  getStatus,
  drawCards as apiDrawCards,
  planAgent,
  testModel,
  streamInterpret
} from './api.js';
import {
  loadStore,
  saveStore,
  createSession,
  cloneSpread,
  resetSlots,
  touchSession,
  addEvent,
  getActiveSession,
  normalizeSession,
  uid
} from './state.js';
import {
  escapeHtml,
  orientationLabel,
  suitLabel,
  sourceLabel,
  cardFace,
  miniCard,
  renderMarkdown,
  formatDate,
  relativeTime,
  statusLabel
} from './ui.js';

const dom = {
  app: document.getElementById('app'),
  headerSessionName: document.getElementById('header-session-name'),
  modelBadge: document.getElementById('model-badge'),
  sidebar: document.getElementById('sidebar'),
  sidebarContent: document.getElementById('sidebar-content'),
  notesSection: document.getElementById('notes-section'),
  notes: document.getElementById('session-notes'),
  notesCount: document.getElementById('notes-count'),
  clientAlias: document.getElementById('client-alias'),
  question: document.getElementById('session-question'),
  status: document.getElementById('session-status'),
  spreadCategory: document.getElementById('spread-category'),
  spreadName: document.getElementById('spread-name'),
  spreadDescription: document.getElementById('spread-description'),
  spreadApproach: document.getElementById('spread-approach'),
  spreadApproachText: document.getElementById('spread-approach-text'),
  spreadMeta: document.getElementById('spread-meta'),
  stage: document.getElementById('tarot-stage'),
  stageHint: document.getElementById('stage-empty-hint'),
  guideSection: document.getElementById('guide-section'),
  library: document.getElementById('card-library'),
  libraryFilters: document.getElementById('library-filters'),
  librarySearch: document.getElementById('library-search'),
  libraryGrid: document.getElementById('library-grid'),
  libraryToggle: document.getElementById('library-toggle'),
  inspector: document.getElementById('inspector'),
  inspectorBody: document.getElementById('inspector-body'),
  modalRoot: document.getElementById('modal-root'),
  toastStack: document.getElementById('toast-stack'),
  presentationBtn: document.getElementById('presentation-btn')
};

let store = loadStore();
const runtime = {
  cards: [],
  cardMap: new Map(),
  builtinDefaults: [],
  builtinSpreads: [],
  status: null,
  selectedPosition: null,
  previewCardId: null,
  previewOrientation: 'upright',
  sidebarTab: 'sessions',
  inspectorTab: 'card',
  guideOpen: true,
  libraryOpen: true,
  libraryFilter: 'all',
  librarySearch: '',
  streaming: null,
  abortController: null,
  modalResolver: null,
  spreadDraft: null,
  dragState: null,
  layoutPersistTimer: null,
  suppressClickUntil: 0,
  quickPick: null,
  settings: { ...store.settings },
  storageWarned: false
};

function activeSession() {
  return getActiveSession(store);
}

function activeSpread() {
  const session = activeSession();
  return session?.spreadSnapshot || cloneSpread(runtime.builtinSpreads[0] || {});
}

function allSpreads() {
  return [...runtime.builtinSpreads, ...store.customSpreads];
}

function findSpread(id) {
  return allSpreads().find((spread) => spread.id === id);
}

function hasSpreadOverride(id) {
  return Boolean(store.spreadOverrides?.[id]);
}

function applyBuiltinSpreadOverrides() {
  runtime.builtinSpreads = runtime.builtinDefaults.map((base) => {
    const override = store.spreadOverrides?.[base.id];
    if (!override) return cloneSpread({ ...base, custom: false });
    return cloneSpread({
      ...base,
      ...override,
      id: base.id,
      name: base.name,
      category: base.category,
      custom: false
    });
  });
}

function backfillSessionReadingApproaches() {
  let changed = false;
  for (const session of store.sessions) {
    const snapshot = session?.spreadSnapshot;
    if (!snapshot || snapshot.custom || snapshot.readingApproach) continue;
    const builtin = runtime.builtinSpreads.find((spread) => spread.id === snapshot.id);
    if (!builtin?.readingApproach) continue;
    snapshot.readingApproach = builtin.readingApproach;
    changed = true;
  }
  return changed;
}

function syncSessionSpread(session, spread) {
  if (!session || session.spreadId !== spread.id) return false;
  const previousSlots = Array.isArray(session.slots) ? session.slots : [];
  session.spreadSnapshot = cloneSpread(spread);
  session.slots = spread.positions.map((_, index) => previousSlots[index] || null);
  session.interpretation = null;
  touchSession(session);
  return true;
}

function cardForSlot(slot) {
  return slot ? runtime.cardMap.get(slot.cardId) : null;
}

function filledSlots(session = activeSession()) {
  return session?.slots?.map((slot, index) => (slot ? { ...slot, position: index } : null)).filter(Boolean) || [];
}

function firstEmptyPosition(session = activeSession(), start = 0) {
  if (!session) return null;
  for (let index = start; index < session.slots.length; index += 1) {
    if (!session.slots[index]) return index;
  }
  for (let index = 0; index < start; index += 1) {
    if (!session.slots[index]) return index;
  }
  return null;
}

function targetPosition() {
  const session = activeSession();
  if (!session) return null;
  if (Number.isInteger(runtime.selectedPosition) && runtime.selectedPosition < session.slots.length) {
    return runtime.selectedPosition;
  }
  return firstEmptyPosition(session);
}

function persist() {
  if (saveStore(store)) return;
  if (!runtime.storageWarned) {
    runtime.storageWarned = true;
    toast('浏览器无法写入本地存储，本次修改可能不会保留。', 'error');
  }
}

function mutate(session = activeSession()) {
  if (session) touchSession(session);
  persist();
}

function toast(message, type = 'info') {
  const node = document.createElement('div');
  node.className = `toast toast-${type}`;
  node.innerHTML = `<span class="toast-mark">${type === 'error' ? '!' : type === 'success' ? '✓' : '·'}</span><span>${escapeHtml(message)}</span>`;
  dom.toastStack.append(node);
  setTimeout(() => node.classList.add('is-leaving'), 3200);
  setTimeout(() => node.remove(), 3600);
}

function ensureSession() {
  let session = activeSession();
  if (!session) {
    const fallback = runtime.builtinSpreads.find((item) => item.id === 'timeline') || runtime.builtinSpreads[0] || allSpreads()[0];
    session = createSession(fallback || { id: 'blank', name: '空白牌阵', positions: [] });
    store.sessions.unshift(session);
    store.activeSessionId = session.id;
    persist();
  }
  return session;
}

function blockedByStream() {
  if (!runtime.streaming) return false;
  toast('本次生成仍在进行，请先停止或等待完成。', 'error');
  return true;
}

function renderHeader() {
  const session = activeSession();
  if (!session) return;
  const spread = activeSpread();
  dom.headerSessionName.textContent = `${session.clientAlias || '未命名客户'} · ${spread.name}`;
  dom.headerSessionName.title = dom.headerSessionName.textContent;
}

function renderFields(force = false) {
  const session = activeSession();
  if (!session) return;
  if (force || document.activeElement !== dom.clientAlias) dom.clientAlias.value = session.clientAlias;
  if (force || document.activeElement !== dom.question) dom.question.value = session.question;
  if (force || document.activeElement !== dom.notes) dom.notes.value = session.notes;
  dom.notesCount.textContent = `${session.notes.length} 字`;
  dom.status.textContent = statusLabel(session.status);
  dom.status.classList.toggle('is-done', session.status === 'done');
  renderHeader();
}

function renderSidebar() {
  const session = activeSession();
  if (!session) return;
  const addButton = document.querySelector('.sidebar-top .icon-btn');
  document.querySelectorAll('.segmented-tab').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.tab === runtime.sidebarTab);
  });
  dom.notesSection.hidden = runtime.sidebarTab !== 'sessions';
  if (addButton) {
    addButton.dataset.action = runtime.sidebarTab === 'sessions' ? 'new-session' : 'create-custom-spread';
    addButton.title = runtime.sidebarTab === 'sessions' ? '新建会话' : '新建自定义牌阵';
  }
  if (runtime.sidebarTab === 'sessions') {
    const rows = [...store.sessions]
      .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
      .map((item) => {
        const active = item.id === session.id;
        const count = filledSlots(item).length;
        return `
          <div class="session-row ${active ? 'is-active' : ''}" data-action="select-session" data-session-id="${escapeHtml(item.id)}" tabindex="0" role="button">
            <div class="session-row-main">
              <div class="session-row-title">
                <span class="status-dot ${item.status === 'done' ? 'done' : ''}"></span>
                <strong>${escapeHtml(item.clientAlias || '未命名客户')}</strong>
              </div>
              <div class="session-row-question">${escapeHtml(item.question || '尚未填写问题')}</div>
              <div class="session-row-meta">
                <span>${escapeHtml(item.spreadSnapshot?.name || '牌阵')}</span>
                <span>${count}/${item.slots.length} 张</span>
                <span>${escapeHtml(relativeTime(item.updatedAt))}</span>
              </div>
            </div>
            <button class="session-delete" type="button" data-action="delete-session-inline" data-session-id="${escapeHtml(item.id)}" title="删除会话" aria-label="删除会话">×</button>
          </div>`;
      }).join('');
    dom.sidebarContent.innerHTML = `
      <button class="new-session-wide" type="button" data-action="new-session">
        <span>＋</span><span>新建咨询会话</span><small>${store.sessions.length} 场</small>
      </button>
      <div class="sidebar-section-head"><span>历史会话</span><strong>最近更新</strong></div>
      <div class="session-list">${rows || '<div class="empty-list">还没有会话。<br>新建一场开始工作。</div>'}</div>`;
    return;
  }
  const spreadRows = allSpreads().map((spread) => {
    const modified = !spread.custom && hasSpreadOverride(spread.id);
    const badge = spread.custom
      ? '<span class="spread-badge custom">自定义</span>'
      : modified
        ? '<span class="spread-badge modified">已修改</span>'
        : '';
    return `
      <div class="spread-row ${session.spreadId === spread.id ? 'is-active' : ''}" data-action="use-spread" data-spread-id="${escapeHtml(spread.id)}" tabindex="0" role="button">
        <div class="spread-row-main">
          <div class="spread-row-title"><strong>${escapeHtml(spread.name)}</strong>${badge}</div>
          <p>${escapeHtml(spread.description || '')}</p>
          <div class="spread-row-meta"><span>${spread.positions.length} 张</span><span>${escapeHtml(spread.category || '牌阵')}</span><span>${escapeHtml(spread.difficulty || '')}</span></div>
        </div>
        <div class="spread-row-actions">
          ${spread.custom
            ? `<button class="mini-icon" type="button" data-action="edit-spread" data-spread-id="${escapeHtml(spread.id)}" title="编辑">✎</button>
               <button class="mini-icon danger" type="button" data-action="delete-spread" data-spread-id="${escapeHtml(spread.id)}" title="删除">×</button>`
            : `<button class="mini-icon" type="button" data-action="edit-spread" data-spread-id="${escapeHtml(spread.id)}" title="编辑内置牌阵">✎</button>
               <button class="mini-icon" type="button" data-action="duplicate-spread" data-spread-id="${escapeHtml(spread.id)}" title="复制为自定义">⧉</button>
               ${modified ? `<button class="mini-icon" type="button" data-action="restore-spread-default" data-spread-id="${escapeHtml(spread.id)}" title="恢复默认">↺</button>` : ''}`}
        </div>
      </div>`;
  }).join('');
  dom.sidebarContent.innerHTML = `
    <button class="new-session-wide" type="button" data-action="create-custom-spread">
      <span>＋</span><span>新建自定义牌阵</span><small>${store.customSpreads.length} 个</small>
    </button>
    <div class="sidebar-section-head"><span>内置与自定义</span><strong>点击使用</strong></div>
    <div class="spread-list">${spreadRows}</div>`;
}

function renderSpreadHeader() {
  const session = activeSession();
  const spread = activeSpread();
  if (!session) return;
  const filled = filledSlots(session).length;
  dom.spreadCategory.textContent = `${spread.category || '牌阵'} · ${spread.difficulty || '自定义'}`;
  dom.spreadName.textContent = spread.name;
  dom.spreadDescription.textContent = spread.description || '暂无牌阵说明。';
  const readingApproach = spread.readingApproach?.trim() || '';
  dom.spreadApproach.hidden = !readingApproach;
  dom.spreadApproachText.textContent = readingApproach;
  dom.spreadMeta.innerHTML = [
    `<span class="meta-chip gold">${spread.positions.length} 个牌位</span>`,
    `<span class="meta-chip">${filled} 张已放置</span>`,
    `<span class="meta-chip">${session.drawMode === 'agent' ? 'Agent 抽牌' : '手动 / 随机'}</span>`,
    ...(spread.useCases || []).slice(0, 2).map((item) => `<span class="meta-chip">${escapeHtml(item)}</span>`)
  ].join('');
}

function renderStage() {
  const session = activeSession();
  const spread = activeSpread();
  if (!session) return;
  const connections = (spread.connections || []).map(([from, to]) => {
    const a = spread.positions[from];
    const b = spread.positions[to];
    if (!a || !b) return '';
    return `<line data-from-index="${from}" data-to-index="${to}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"></line>`;
  }).join('');
  const nodes = spread.positions.map((position, index) => {
    const slot = session.slots[index];
    const card = cardForSlot(slot);
    const selected = runtime.selectedPosition === index;
    const rotated = Number(position.rotation) === 90;
    return `
      <div class="position-node ${selected ? 'is-selected' : ''} ${rotated ? 'rotated' : ''}" data-position="${index}" style="left:${(position.x / 10).toFixed(2)}%;top:${(position.y / 7).toFixed(2)}%">
        <div class="position-label" title="${escapeHtml(`${position.order}. ${position.label}`)}">
          <span class="order-badge">${position.order}</span>
          <span class="position-label-text">${escapeHtml(position.label)}</span>
        </div>
        ${card ? `
          <div class="slot-card" data-action="select-slot" data-position="${index}" role="button" tabindex="0" title="${escapeHtml(`${card.name} · ${orientationLabel(slot.reversed)}`)}">
            ${cardFace(card, { reversed: slot.reversed, locked: slot.locked })}
            <span class="source-mark">${escapeHtml(sourceLabel(slot.source))}</span>
          </div>
          <div class="slot-actions">
            <button class="slot-action ${slot.locked ? 'is-locked' : ''}" type="button" data-action="toggle-lock" data-position="${index}" title="${slot.locked ? '解锁' : '锁定牌位'}">◇</button>
            <button class="slot-action" type="button" data-action="toggle-reverse" data-position="${index}" title="切换正逆位">↻</button>
            <button class="slot-action" type="button" data-action="remove-slot" data-position="${index}" title="移除牌">×</button>
          </div>`
        : `
          <button class="slot-button" type="button" data-action="select-slot" data-position="${index}" title="${escapeHtml(`第 ${position.order} 位：${position.description}`)}">
            <span class="empty-plus">＋</span>
            <span class="empty-tag">拖入</span>
          </button>`}
        <div class="position-guide">${escapeHtml(position.description || '')}</div>
      </div>`;
  }).join('');
  dom.stage.dataset.density = spread.positions.length >= 8 ? 'compact' : 'normal';
  dom.stage.innerHTML = `
    <svg class="stage-connections" viewBox="0 0 1000 700" preserveAspectRatio="none" aria-hidden="true">${connections}</svg>
    ${nodes}`;
  dom.stageHint.classList.toggle('is-hidden', filledSlots(session).length > 0);
}

function renderGuide() {
  const session = activeSession();
  const spread = activeSpread();
  if (!session) return;
  const items = spread.positions.map((position, index) => {
    const slot = session.slots[index];
    const card = cardForSlot(slot);
    return `
      <button class="guide-item ${card ? 'is-filled' : ''}" type="button" data-action="select-slot" data-position="${index}">
        <div class="guide-item-top">
          <span class="order-badge">${position.order}</span>
          <strong>${escapeHtml(position.label)}</strong>
          <span class="guide-state">${card ? `${escapeHtml(card.name)} · ${orientationLabel(slot.reversed)}` : '待放牌'}</span>
        </div>
        <p><label>位置</label>${escapeHtml(position.description || '')}</p>
        <p><label>读牌</label>${escapeHtml(position.readingGuide || '')}</p>
      </button>`;
  }).join('');
  dom.guideSection.innerHTML = `
    <details class="guide-card" ${runtime.guideOpen ? 'open' : ''}>
      <summary>
        <span>牌位注释 · 按阅读次序</span>
        <small>${spread.positions.length} 个位置 · 新手辅助</small>
      </summary>
      <div class="guide-grid">${items}</div>
    </details>`;
}

function filteredCards() {
  const query = runtime.librarySearch.trim().toLowerCase();
  return runtime.cards.filter((card) => {
    const suit = card.arcana === 'major' ? 'major' : card.suit;
    if (runtime.libraryFilter !== 'all' && suit !== runtime.libraryFilter) return false;
    if (!query) return true;
    const haystack = [card.name, card.en, card.element, ...(card.keywords?.upright || []), ...(card.keywords?.reversed || [])]
      .join(' ').toLowerCase();
    return haystack.includes(query);
  });
}

function renderLibrary() {
  const filters = [
    ['all', '全部', runtime.cards.length],
    ['major', '大阿卡纳', runtime.cards.filter((card) => card.arcana === 'major').length],
    ['wands', '权杖', runtime.cards.filter((card) => card.suit === 'wands').length],
    ['cups', '圣杯', runtime.cards.filter((card) => card.suit === 'cups').length],
    ['swords', '宝剑', runtime.cards.filter((card) => card.suit === 'swords').length],
    ['pentacles', '星币', runtime.cards.filter((card) => card.suit === 'pentacles').length]
  ];
  dom.libraryFilters.innerHTML = filters.map(([id, label, count]) => `
    <button class="library-filter ${runtime.libraryFilter === id ? 'is-active' : ''}" type="button" data-action="library-filter" data-filter="${id}">${label}<small>${count}</small></button>
  `).join('');
  const cards = filteredCards();
  dom.libraryGrid.innerHTML = cards.length
    ? cards.map((card) => `
      <button class="library-card ${runtime.previewCardId === card.id ? 'is-active' : ''}" type="button" draggable="true" data-action="preview-card" data-card-id="${escapeHtml(card.id)}" data-suit="${escapeHtml(card.arcana === 'major' ? 'major' : card.suit)}">
        ${miniCard(card)}
        <span class="library-card-keywords">${escapeHtml((card.keywords?.upright || []).slice(0, 2).join(' · '))}</span>
      </button>`).join('')
    : '<div class="library-empty">没有匹配的牌。<br>试试牌名、花色或关键词。</div>';
  dom.library.classList.toggle('is-open', runtime.libraryOpen);
  if (dom.libraryToggle) dom.libraryToggle.textContent = runtime.libraryOpen ? '收起牌库' : '展开牌库';
}

function renderCardText(value) {
  return String(value || '')
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

function safeSourceUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && url.hostname === 'tarot.run') return url.href;
  } catch {
    return '';
  }
  return '';
}

function renderCorrespondences(correspondences = {}) {
  const rows = Object.entries(correspondences)
    .map(([label, value]) => `<div class="correspondence-row"><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`)
    .join('');
  return rows ? `<dl class="correspondence-grid">${rows}</dl>` : '';
}

function renderCardInspector() {
  const session = activeSession();
  const spread = activeSpread();
  const previewCard = runtime.previewCardId ? runtime.cardMap.get(runtime.previewCardId) : null;
  const selectedIndex = runtime.selectedPosition;
  const slot = Number.isInteger(selectedIndex) ? session?.slots[selectedIndex] : null;
  const selectedCard = cardForSlot(slot);
  const card = previewCard || selectedCard;
  const reversed = previewCard ? runtime.previewOrientation === 'reversed' : Boolean(slot?.reversed);
  const position = Number.isInteger(selectedIndex) ? spread.positions[selectedIndex] : null;
  const target = targetPosition();

  if (!card) {
    if (position) {
      return `
        <div class="inspector-scroll">
          <div class="inspector-kicker">第 ${position.order} 位</div>
          <h2 class="inspector-title">${escapeHtml(position.label)}</h2>
          <p class="inspector-lead">${escapeHtml(position.description || '')}</p>
          <section class="insight-block">
            <h3>读牌提示</h3>
            <p>${escapeHtml(position.readingGuide || '先描述第一印象，再回到客户的问题。')}</p>
          </section>
          <div class="empty-inspector">
            <span class="empty-glyph">—</span>
            <strong>这个牌位还没有牌</strong>
            <p>从底部牌库拖入，或点击“快速录入”选择一张牌。</p>
            <button class="btn btn-soft" type="button" data-action="quick-fill">选择一张牌</button>
          </div>
        </div>`;
    }
    return `
      <div class="inspector-empty">
        <span class="empty-seal">牌</span>
        <h2>选择一张牌开始</h2>
        <p>点击牌阵中的牌位，或从牌库点选任意一张牌，这里会显示正位与逆位的完整释义。</p>
        <div class="inspector-hints">
          <span><b>1</b> 拖入牌库中的牌</span>
          <span><b>2</b> 查看牌位与方向</span>
          <span><b>3</b> 让 AI 结合问题解读</span>
        </div>
      </div>`;
  }

  const meaning = card.meaning?.[reversed ? 'reversed' : 'upright'] || '';
  const keywords = card.keywords?.[reversed ? 'reversed' : 'upright'] || [];
  const alternate = card.meaning?.[reversed ? 'upright' : 'reversed'] || '';
  const alternateKeywords = card.keywords?.[reversed ? 'upright' : 'reversed'] || [];
  const details = card.details || {};
  const orientation = reversed ? 'reversed' : 'upright';
  const fullMeaning = details[orientation] || meaning;
  const sourceUrl = safeSourceUrl(details.source?.url);
  const contextLine = previewCard
    ? `牌库预览${target !== null ? ` · 将放入第 ${spread.positions[target]?.order || target + 1} 位` : ''}`
    : `第 ${position?.order || '?'} 位 · ${position?.label || '牌位'}`;
  return `
    <div class="inspector-scroll">
      <div class="inspector-kicker">${escapeHtml(contextLine)}</div>
      <div class="inspector-title-row">
        <div>
          <h2 class="inspector-title">${escapeHtml(card.name)}</h2>
          <p class="inspector-subtitle">${escapeHtml(card.en)} · ${escapeHtml(suitLabel(card))}${card.element ? ` · ${escapeHtml(card.element)}元素` : ''}</p>
        </div>
        <span class="orientation-badge ${reversed ? 'is-reversed' : ''}">${orientationLabel(reversed)}</span>
      </div>
      <div class="inspector-card-row">
        <div class="inspector-card-art">${cardFace(card, { reversed })}</div>
        <div class="orientation-panel">
          <div class="orientation-switch" role="group" aria-label="选择正逆位">
            <button type="button" class="${!reversed ? 'is-active' : ''}" data-action="set-orientation" data-value="upright">正位</button>
            <button type="button" class="${reversed ? 'is-active' : ''}" data-action="set-orientation" data-value="reversed">逆位</button>
          </div>
          <p class="orientation-note">${previewCard ? '切换方向可预览释义。' : '切换方向会同步修改牌阵中的这张牌。'}</p>
        </div>
      </div>
      <div class="keyword-pills">${keywords.map((item) => `<span>${escapeHtml(item)}</span>`).join('')}</div>
      <section class="insight-block card-summary">
        <h3>一句话牌意</h3>
        <p>${escapeHtml(meaning)}</p>
      </section>
      <section class="insight-block primary-meaning rich-meaning">
        <div class="block-heading">
          <h3>完整牌义</h3>
          <span>${orientationLabel(reversed)}</span>
        </div>
        <div class="detail-prose">${renderCardText(fullMeaning)}</div>
      </section>
      <section class="insight-block detail-topic">
        <div class="block-heading">
          <h3>感情与关系</h3>
          <span>正位主题</span>
        </div>
        <div class="detail-prose">${renderCardText(details.love)}</div>
      </section>
      <section class="insight-block detail-topic">
        <div class="block-heading">
          <h3>事业与财运</h3>
          <span>正位主题</span>
        </div>
        <div class="detail-prose">${renderCardText(details.career)}</div>
      </section>
      <details class="inspector-section" open>
        <summary><span>牌面象征与图像</span><small>图像与符号</small></summary>
        <div class="detail-prose">${renderCardText(details.symbolism)}</div>
      </details>
      <section class="insight-block guidance-block">
        <div class="block-heading">
          <h3>行动建议</h3>
          <span>可执行方向</span>
        </div>
        <div class="detail-prose">${renderCardText(details.advice || card.guidance || '')}</div>
      </section>
      ${position ? `
        <section class="position-note-block">
          <span class="eyebrow">牌位语境 · 第 ${position.order} 位</span>
          <h3>${escapeHtml(position.label)}</h3>
          <p>${escapeHtml(position.description || '')}</p>
          <p class="reading-tip"><label>读牌提示</label>${escapeHtml(position.readingGuide || '')}</p>
        </section>` : ''}
      <details class="inspector-section">
        <summary><span>是非倾向</span><small>${escapeHtml(details.yesNo?.verdict || '不确定')}</small></summary>
        <div class="yes-no-block">
          <strong>${escapeHtml(details.yesNo?.verdict || '不确定')}</strong>
          <div class="detail-prose">${renderCardText(details.yesNo?.text)}</div>
        </div>
      </details>
      <details class="inspector-section">
        <summary><span>对应关系</span><small>元素 · 占星 · 数字</small></summary>
        ${renderCorrespondences(details.correspondences)}
      </details>
      <details class="alternate-meaning">
        <summary>查看${orientationLabel(!reversed)}释义 <small>${escapeHtml(alternateKeywords.slice(0, 2).join(' · '))}</small></summary>
        <div class="detail-prose">${renderCardText(details[reversed ? 'upright' : 'reversed'] || alternate)}</div>
      </details>
      <div class="inspector-actions">
        ${previewCard
          ? `<button class="btn btn-gold" type="button" data-action="insert-preview-card">放入${target !== null ? `第 ${spread.positions[target]?.order || target + 1} 位` : '牌阵'}</button>
             <button class="btn btn-ghost" type="button" data-action="clear-preview">取消预览</button>`
          : `<button class="btn btn-soft" type="button" data-action="toggle-reverse" data-position="${selectedIndex}">切换${orientationLabel(!reversed)}</button>
             <button class="btn btn-ghost" type="button" data-action="open-reading-tab">结合牌阵解读</button>`}
      </div>
      ${details.source ? `
        <footer class="source-note">
          <span>牌义来源</span>
          ${sourceUrl ? `<a href="${escapeHtml(sourceUrl)}" target="_blank" rel="noreferrer">${escapeHtml(details.source.name || 'Tarot Run')}</a>` : `<strong>${escapeHtml(details.source.name || 'Tarot Run')}</strong>`}
          <small>更新于 ${escapeHtml(details.source.updatedAt || '未知日期')}</small>
        </footer>` : ''}
    </div>`;
}

function renderChatMessage(message) {
  const isAssistant = message.role === 'assistant';
  const content = isAssistant
    ? renderMarkdown(message.content)
    : escapeHtml(message.content).replace(/\n/g, '<br>');
  return `
    <article class="chat-message ${message.role}" data-message-id="${escapeHtml(message.id)}">
      <div class="chat-avatar">${isAssistant ? 'AI' : '你'}</div>
      <div class="chat-main">
        <div class="chat-meta">
          <span>${isAssistant ? (message.kind === 'reading' ? '牌阵解读' : '解读助手') : '占卜师'}</span>
          <time>${escapeHtml(formatDate(message.at))}</time>
        </div>
        <div class="chat-content">${content}</div>
      </div>
    </article>`;
}

function streamingBubble() {
  if (!runtime.streaming) return '';
  const content = runtime.streaming.content
    ? renderMarkdown(runtime.streaming.content)
    : '<span class="typing-indicator"><i></i><i></i><i></i></span>';
  return `
    <article class="chat-message assistant is-streaming" id="streaming-bubble">
      <div class="chat-avatar">AI</div>
      <div class="chat-main">
        <div class="chat-meta">
          <span>${runtime.streaming.fallback ? '模型不可用 · 正在切换本地解读' : (runtime.streaming.mode === 'reading' ? '正在整理牌阵' : '正在思考')}</span>
          <button class="text-button" type="button" data-action="stop-stream">停止</button>
        </div>
        <div class="chat-content">${content}<span class="stream-caret"></span></div>
      </div>
    </article>`;
}

function renderReadingInspector() {
  const session = activeSession();
  const spread = activeSpread();
  const filled = filledSlots(session).length;
  const messages = session?.messages || [];
  const welcome = messages.length || runtime.streaming ? '' : `
    <div class="chat-welcome">
      <span class="empty-seal small">问</span>
      <strong>把客户的问题带进来</strong>
      <p>可以直接写问题、背景、客户原话或你注意到的细节。牌阵、备注与正逆位会一起发送给模型。</p>
      <div class="suggestion-list">
        <button type="button" data-action="generate-reading">生成完整牌阵解读</button>
        <button type="button" data-action="chat-suggestion" data-text="请先指出牌阵里最关键的一张牌，并说明它为什么最值得先讨论。">从最关键的牌开始</button>
        <button type="button" data-action="chat-suggestion" data-text="这些牌之间有哪些相互呼应或冲突？请结合具体位置说明。">看牌与牌的关系</button>
        <button type="button" data-action="chat-suggestion" data-text="如果客户想要一个可执行的下一步，你会建议先确认什么？">整理行动建议</button>
      </div>
    </div>`;
  const modelView = resolveEngineView();
  return `
    <div class="reading-shell">
      <div class="reading-context">
        <div>
          <span class="eyebrow">当前解读上下文</span>
          <strong>${escapeHtml(spread.name)} · ${filled}/${spread.positions.length} 张</strong>
        </div>
        <span class="reading-model" title="${escapeHtml(modelView.title)}">${escapeHtml(modelView.shortLabel)}</span>
      </div>
      <div class="reading-actions">
        <button class="btn btn-gold btn-small" type="button" data-action="generate-reading" ${runtime.streaming ? 'disabled' : ''}>生成完整解读</button>
        <button class="btn btn-ghost btn-small" type="button" data-action="focus-question">补问题背景</button>
      </div>
      <div class="chat-messages" id="chat-messages">
        ${welcome}
        ${messages.map(renderChatMessage).join('')}
        ${streamingBubble()}
      </div>
      <form class="chat-composer" id="chat-form">
        <textarea id="chat-input" rows="3" maxlength="4000" placeholder="写下客户的问题、背景或你想追问的角度…" ${runtime.streaming ? 'disabled' : ''}></textarea>
        <div class="composer-footer">
          <span>Enter 发送 · Shift+Enter 换行</span>
          <button class="btn btn-gold btn-small" type="submit" ${runtime.streaming ? 'disabled' : ''}>发送</button>
        </div>
      </form>
    </div>`;
}

function renderInspector() {
  document.querySelectorAll('.inspector-tab').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.tab === runtime.inspectorTab);
  });
  dom.inspectorBody.innerHTML = runtime.inspectorTab === 'card'
    ? renderCardInspector()
    : renderReadingInspector();
}

function resolveEngineView() {
  const settings = runtime.settings || {};
  const status = runtime.status || {};
  const engine = ['auto', 'local', 'model'].includes(settings.engine) ? settings.engine : 'auto';
  const configured = Boolean(
    settings.apiKey ||
    /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(settings.baseUrl || '') ||
    status.modelConfigured ||
    status.localProviderAvailable
  );
  const modelLabel = settings.model || status.model || '模型已配置';
  if (engine === 'local') {
    return {
      label: '本地解读',
      shortLabel: '本地结构化解读',
      local: true,
      error: false,
      title: '当前强制使用本地结构化解读，不会发送到外部模型。'
    };
  }
  if (engine === 'model' && !configured) {
    return {
      label: '模型未配置',
      shortLabel: '模型未配置',
      local: false,
      error: true,
      title: '已选择模型解读，但尚未配置 API Key 或本地模型地址。'
    };
  }
  if (configured) {
    return {
      label: modelLabel,
      shortLabel: modelLabel,
      local: false,
      error: false,
      title: engine === 'auto'
        ? `自动模式：优先使用 ${modelLabel}，连接失败时回退到本地解读。`
        : `当前使用模型：${modelLabel}`
    };
  }
  return {
    label: '本地兜底',
    shortLabel: '本地结构化解读',
    local: true,
    error: false,
    title: '未检测到模型配置，自动使用本地结构化解读。'
  };
}

function updateModelBadge() {
  const view = resolveEngineView();
  dom.modelBadge.classList.toggle('is-local', view.local);
  dom.modelBadge.classList.toggle('is-error', view.error);
  dom.modelBadge.innerHTML = `<i></i><span>${escapeHtml(view.label)}</span>`;
  dom.modelBadge.title = view.title;
}

function renderAll(forceFields = false) {
  const session = activeSession();
  if (!session) return;
  if (runtime.selectedPosition !== null && runtime.selectedPosition >= session.slots.length) {
    runtime.selectedPosition = null;
  }
  renderFields(forceFields);
  renderSidebar();
  renderSpreadHeader();
  renderStage();
  renderGuide();
  renderLibrary();
  renderInspector();
  updateModelBadge();
  if (dom.presentationBtn) dom.presentationBtn.textContent = document.body.classList.contains('is-presenting') ? '退出展示' : '展示';
}

function scrollChat(smooth = false) {
  const node = document.getElementById('chat-messages');
  if (node) node.scrollTo({ top: node.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
}

function closeMobilePanels() {
  document.body.classList.remove('sidebar-open', 'inspector-open');
}

function openInspectorOnMobile() {
  if (window.innerWidth <= 1000) {
    document.body.classList.remove('sidebar-open');
    document.body.classList.add('inspector-open');
  }
}

function openModal({ title, subtitle = '', content = '', footer = '', wide = false }) {
  dom.modalRoot.innerHTML = `
    <div class="modal-backdrop" data-modal-backdrop>
      <section class="modal-card ${wide ? 'is-wide' : ''}" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
        <header class="modal-head">
          <div><span class="eyebrow">ARCANA DESK</span><h2>${escapeHtml(title)}</h2>${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}</div>
          <button class="icon-btn" type="button" data-action="close-modal" aria-label="关闭">×</button>
        </header>
        <div class="modal-body">${content}</div>
        ${footer ? `<footer class="modal-footer">${footer}</footer>` : ''}
      </section>
    </div>`;
  document.body.classList.add('modal-open');
  requestAnimationFrame(() => dom.modalRoot.querySelector('input, textarea, select, button')?.focus());
}

function closeModal(result = null) {
  const resolver = runtime.modalResolver;
  runtime.modalResolver = null;
  dom.modalRoot.innerHTML = '';
  document.body.classList.remove('modal-open');
  if (resolver) resolver(result);
}

function confirmDialog({ title, message, detail = '', confirmText = '继续', cancelText = '取消', danger = false }) {
  return new Promise((resolve) => {
    runtime.modalResolver = resolve;
    openModal({
      title,
      content: `
        <div class="confirm-content">
          <p>${escapeHtml(message)}</p>
          ${detail ? `<div class="confirm-detail">${escapeHtml(detail)}</div>` : ''}
        </div>`,
      footer: `
        <button class="btn btn-ghost" type="button" data-action="modal-cancel">${escapeHtml(cancelText)}</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-gold'}" type="button" data-action="modal-confirm">${escapeHtml(confirmText)}</button>`
    });
  });
}

function detectProvider(settings) {
  if (!settings.baseUrl) return 'custom';
  if (settings.baseUrl.includes('deepseek')) return 'deepseek';
  if (settings.baseUrl.includes('openai.com')) return 'openai';
  if (/localhost|127\.0\.0\.1/.test(settings.baseUrl)) return 'ollama';
  return 'custom';
}

function syncEngineFields() {
  const engine = dom.modalRoot.querySelector('#setting-engine')?.value || 'auto';
  const local = engine === 'local';
  dom.modalRoot.querySelectorAll('[data-model-field]').forEach((field) => {
    field.classList.toggle('is-disabled', local);
    field.querySelectorAll('input, select').forEach((input) => {
      input.disabled = local;
    });
  });
  const help = dom.modalRoot.querySelector('#settings-engine-help');
  if (help) {
    help.textContent = {
      auto: '推荐。优先调用已配置模型；网络或额度异常时自动切换为本地解读，并在对话中注明。',
      local: '完全离线。按牌位、正逆位、花色与数字结构生成结构化草稿，不需要 API Key。',
      model: '只走模型。连接失败会直接报错，适合确认 API 与网络是否稳定。'
    }[engine];
  }
}

function openSettings() {
  const settings = runtime.settings;
  const status = runtime.status || {};
  const preset = detectProvider(settings);
  const statusText = status.modelConfigured
    ? '服务端已检测到模型密钥；下方留空即可使用服务端配置。'
    : status.localProviderAvailable
      ? '已检测到本地模型地址，可直接连接 Ollama 等兼容服务。'
      : '当前未检测到服务端密钥，仍可使用内置的本地结构化解读。';
  openModal({
    title: '模型与解读设置',
    subtitle: 'OpenAI Chat Completions 兼容接口',
    content: `
      <div class="settings-note"><span>✦</span><p>${escapeHtml(statusText)}<br>配置保存在当前浏览器的本地存储中，仅用于这台设备。</p></div>
      <div class="form-grid settings-grid">
        <label class="form-field span-2"><span>解读引擎</span>
          <select id="setting-engine">
            <option value="auto" ${settings.engine === 'auto' ? 'selected' : ''}>自动 · 优先模型，失败回退本地</option>
            <option value="local" ${settings.engine === 'local' ? 'selected' : ''}>仅本地 · 不联网</option>
            <option value="model" ${settings.engine === 'model' ? 'selected' : ''}>仅模型 · 失败直接提示</option>
          </select>
        </label>
        <div class="settings-engine-help span-2" id="settings-engine-help"></div>
        <label class="form-field span-2" data-model-field><span>服务商预设</span>
          <select id="setting-preset">
            <option value="deepseek" ${preset === 'deepseek' ? 'selected' : ''}>DeepSeek</option>
            <option value="openai" ${preset === 'openai' ? 'selected' : ''}>OpenAI</option>
            <option value="ollama" ${preset === 'ollama' ? 'selected' : ''}>Ollama / 本地兼容接口</option>
            <option value="custom" ${preset === 'custom' ? 'selected' : ''}>自定义</option>
          </select>
        </label>
        <label class="form-field span-2" data-model-field><span>Base URL</span>
          <input id="setting-base-url" type="url" value="${escapeHtml(settings.baseUrl)}" placeholder="https://api.deepseek.com">
        </label>
        <label class="form-field" data-model-field><span>模型名称</span>
          <input id="setting-model" type="text" value="${escapeHtml(settings.model)}" placeholder="deepseek-chat">
        </label>
        <label class="form-field" data-model-field><span>API Key</span>
          <input id="setting-api-key" type="password" value="${escapeHtml(settings.apiKey)}" placeholder="留空则使用服务端 .env" autocomplete="off">
        </label>
        <label class="form-field span-2"><span>逆位概率 <b id="reversal-value">${Math.round(settings.reversalProbability * 100)}%</b></span>
          <input id="setting-reversal" type="range" min="0" max="100" step="5" value="${Math.round(settings.reversalProbability * 100)}">
        </label>
      </div>
      <div class="settings-test-result" id="settings-test-result"></div>`,
    footer: `
      <button class="btn btn-ghost" type="button" data-action="close-modal">取消</button>
      <button class="btn btn-soft" type="button" data-action="test-settings">测试连接</button>
      <button class="btn btn-gold" type="button" data-action="save-settings">保存设置</button>`
  });
  syncEngineFields();
}

function readSettingsForm() {
  return {
    engine: dom.modalRoot.querySelector('#setting-engine')?.value || 'auto',
    baseUrl: dom.modalRoot.querySelector('#setting-base-url')?.value.trim() || '',
    model: dom.modalRoot.querySelector('#setting-model')?.value.trim() || '',
    apiKey: dom.modalRoot.querySelector('#setting-api-key')?.value.trim() || '',
    reversalProbability: Number(dom.modalRoot.querySelector('#setting-reversal')?.value || 25) / 100
  };
}

async function testSettings() {
  const result = dom.modalRoot.querySelector('#settings-test-result');
  const config = readSettingsForm();
  if (config.engine === 'local') {
    result.className = 'settings-test-result is-ok';
    result.textContent = '本地解读无需连接。牌阵、牌义与结构化解读都在本机完成。';
    return;
  }
  if (!config.baseUrl && !config.apiKey && !runtime.status?.modelConfigured && !runtime.status?.localProviderAvailable) {
    result.className = 'settings-test-result is-error';
    result.textContent = '请填写 API Key、Base URL，或在服务端 .env 中配置密钥。';
    return;
  }
  result.className = 'settings-test-result is-loading';
  result.textContent = '正在连接模型服务…';
  try {
    const reply = await testModel(config);
    result.className = 'settings-test-result is-ok';
    result.textContent = `连接成功 · ${reply.model || config.model || '模型'} · ${reply.reply || 'OK'}`;
  } catch (error) {
    result.className = 'settings-test-result is-error';
    result.textContent = error.message;
  }
}

function saveSettings() {
  const next = readSettingsForm();
  if (next.baseUrl && !/^https?:\/\//i.test(next.baseUrl)) {
    toast('Base URL 需要以 http:// 或 https:// 开头。', 'error');
    return;
  }
  runtime.settings = next;
  store.settings = { ...next };
  persist();
  updateModelBadge();
  closeModal();
  toast('模型设置已保存。', 'success');
  renderInspector();
}

function clampCanvasValue(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function dragBoundsFor(node, stageRect) {
  const stageWidth = stageRect.width || 1;
  const stageHeight = stageRect.height || 1;
  const nodeWidth = node.offsetWidth || stageWidth * 0.1;
  const nodeHeight = node.offsetHeight || stageHeight * 0.18;
  const rotated = node.classList.contains('rotated');
  const visualWidth = Math.max(nodeWidth, rotated ? nodeHeight * 0.84 : 0);
  const halfWidth = visualWidth / 2 * (1000 / stageWidth);
  const halfHeight = nodeHeight / 2 * (700 / stageHeight);
  return {
    minX: Math.min(halfWidth + 6, 500),
    maxX: Math.max(1000 - halfWidth - 6, 500),
    minY: Math.min(halfHeight + 6, 350),
    maxY: Math.max(700 - halfHeight - 6, 350)
  };
}

function updateStageConnections(index, spread) {
  dom.stage.querySelectorAll('.stage-connections line').forEach((line) => {
    const from = Number(line.dataset.fromIndex);
    const to = Number(line.dataset.toIndex);
    if (from === index) {
      const position = spread.positions[from];
      line.setAttribute('x1', String(position.x));
      line.setAttribute('y1', String(position.y));
    }
    if (to === index) {
      const position = spread.positions[to];
      line.setAttribute('x2', String(position.x));
      line.setAttribute('y2', String(position.y));
    }
  });
}

function persistSpreadPosition(spread, index) {
  const position = spread.positions[index];
  if (!position) return;
  if (spread.custom) {
    const customSpread = store.customSpreads.find((item) => item.id === spread.id);
    const customPosition = customSpread?.positions?.[index];
    if (customPosition) {
      customPosition.x = position.x;
      customPosition.y = position.y;
    }
    return;
  }
  const base = runtime.builtinDefaults.find((item) => item.id === spread.id);
  if (!base) return;
  const effective = runtime.builtinSpreads.find((item) => item.id === base.id) || base;
  const override = cloneSpread({
    ...effective,
    id: base.id,
    name: base.name,
    category: base.category,
    custom: false
  });
  const overridePosition = override.positions[index];
  if (!overridePosition) return;
  overridePosition.x = position.x;
  overridePosition.y = position.y;
  store.spreadOverrides = { ...store.spreadOverrides, [base.id]: override };
}

function queueLayoutPersist(session) {
  touchSession(session);
  if (runtime.layoutPersistTimer) return;
  runtime.layoutPersistTimer = window.setTimeout(() => {
    runtime.layoutPersistTimer = null;
    persist();
  }, 120);
}

function flushLayoutPersist(session) {
  if (runtime.layoutPersistTimer) {
    window.clearTimeout(runtime.layoutPersistTimer);
    runtime.layoutPersistTimer = null;
  }
  touchSession(session);
  persist();
}

function finishPositionDrag(event) {
  const drag = runtime.dragState;
  if (!drag || drag.pointerId !== event.pointerId) return;
  runtime.dragState = null;
  drag.node.classList.remove('is-dragging');
  document.body.classList.remove('is-dragging-position');
  try {
    if (drag.node.hasPointerCapture?.(drag.pointerId)) drag.node.releasePointerCapture(drag.pointerId);
  } catch {
    // Pointer capture may already be released after cancellation.
  }
  if (!drag.moved) return;
  runtime.suppressClickUntil = Date.now() + 400;
  runtime.selectedPosition = drag.index;
  runtime.previewCardId = null;
  runtime.inspectorTab = 'card';
  flushLayoutPersist(drag.session);
  if (!drag.spread.custom) {
    applyBuiltinSpreadOverrides();
    renderSidebar();
  }
  renderGuide();
  renderInspector();
  toast('牌阵布局已保存。', 'success');
}

function nextOpenCanvasPosition(positions) {
  const candidates = [
    { x: 500, y: 350 }, { x: 250, y: 180 }, { x: 750, y: 180 },
    { x: 250, y: 520 }, { x: 750, y: 520 }, { x: 120, y: 350 },
    { x: 880, y: 350 }, { x: 500, y: 130 }, { x: 500, y: 570 },
    { x: 150, y: 150 }, { x: 850, y: 150 }, { x: 150, y: 550 }, { x: 850, y: 550 }
  ];
  let best = candidates[0];
  let bestDistance = -1;
  for (const candidate of candidates) {
    const nearest = positions.length
      ? Math.min(...positions.map((position) => Math.hypot(candidate.x - position.x, candidate.y - position.y)))
      : Infinity;
    if (nearest > bestDistance) {
      best = candidate;
      bestDistance = nearest;
    }
  }
  return { ...best };
}

function autoLayout(positions) {
  const count = positions.length;
  if (count === 1) {
    positions[0].x = 500;
    positions[0].y = 360;
    return;
  }
  if (count <= 5) {
    positions.forEach((position, index) => {
      position.x = Math.round(120 + (760 * index) / Math.max(1, count - 1));
      position.y = 360;
    });
    return;
  }
  const columns = Math.ceil(count / 2);
  positions.forEach((position, index) => {
    const row = Math.floor(index / columns);
    const col = index % columns;
    position.x = Math.round(120 + (760 * col) / Math.max(1, columns - 1));
    position.y = row === 0 ? 250 : 490;
  });
}

function createBlankSpreadDraft() {
  const draft = {
    id: uid('custom-spread'), name: '', en: '', category: '自定义', difficulty: '自定义',
    description: '', readingApproach: '', useCases: [], custom: true, stage: { width: 1000, height: 700 }, connections: [],
    positions: ['起点', '核心', '走向'].map((label, index) => ({
      order: index + 1, label, description: '说明这个位置在本次咨询中负责观察什么。',
      readingGuide: '先描述第一印象，再回到客户的问题。', x: 0, y: 0, rotation: 0
    }))
  };
  autoLayout(draft.positions);
  return draft;
}

function openSpreadEditor(existing = null, options = {}) {
  const asCopy = Boolean(options.asCopy);
  const editingBuiltin = Boolean(existing && !existing.custom && !asCopy);
  let draft;
  if (existing) {
    draft = cloneSpread(existing);
    if (asCopy) {
      draft.id = uid('custom-spread');
      draft.name = `${existing.name} · 副本`;
      draft.custom = true;
      draft.category = existing.category === '经典' ? '自定义' : existing.category || '自定义';
      draft.difficulty = '自定义';
    }
  } else {
    draft = createBlankSpreadDraft();
  }
  draft.custom = editingBuiltin ? false : true;
  runtime.spreadDraft = draft;
  openModal({
    title: editingBuiltin
      ? '编辑内置牌阵'
      : existing && existing.custom && !asCopy
        ? '编辑自定义牌阵'
        : asCopy
          ? '复制为自定义牌阵'
          : '新建自定义牌阵',
    subtitle: editingBuiltin
      ? '可修改说明、牌位、注释与坐标；名称与分类保持内置设定'
      : '牌位次序、位置意义与读牌提示会显示在牌阵旁',
    wide: true,
    content: renderSpreadEditorBody(),
    footer: `
      <button class="btn btn-ghost" type="button" data-action="close-modal">取消</button>
      <button class="btn btn-soft" type="button" data-action="spread-auto-layout">自动排布</button>
      <button class="btn btn-soft" type="button" data-action="spread-add-position">＋ 添加牌位</button>
      <button class="btn btn-gold" type="button" data-action="save-spread">保存牌阵</button>`
  });
}

function renderSpreadEditorBody() {
  const draft = runtime.spreadDraft;
  const editingBuiltin = draft.custom === false;
  const rows = draft.positions.map((position, index) => `
    <div class="spread-position-editor" data-row-index="${index}">
      <div class="spread-position-head">
        <span class="order-badge">${index + 1}</span><strong>第 ${index + 1} 位</strong>
        <button class="mini-icon danger" type="button" data-action="spread-remove-position" data-index="${index}" title="删除此牌位" ${draft.positions.length <= 1 ? 'disabled' : ''}>×</button>
      </div>
      <div class="form-grid position-form-grid">
        <label class="form-field"><span>位置名称</span><input data-field="label" type="text" maxlength="40" value="${escapeHtml(position.label)}" placeholder="例如：现状"></label>
        <label class="form-field"><span>旋转</span><select data-field="rotation"><option value="0" ${Number(position.rotation) === 0 ? 'selected' : ''}>正常</option><option value="90" ${Number(position.rotation) === 90 ? 'selected' : ''}>横放</option></select></label>
        <label class="form-field span-2"><span>位置意义</span><textarea data-field="description" rows="2" maxlength="500" placeholder="这个位置负责观察什么？">${escapeHtml(position.description)}</textarea></label>
        <label class="form-field span-2"><span>读牌提示</span><textarea data-field="readingGuide" rows="2" maxlength="500" placeholder="新手占卜师在这个位置应关注什么？">${escapeHtml(position.readingGuide)}</textarea></label>
        <label class="form-field"><span>X 坐标 <small>0-1000</small></span><input data-field="x" type="number" min="0" max="1000" value="${Math.round(position.x)}"></label>
        <label class="form-field"><span>Y 坐标 <small>0-700</small></span><input data-field="y" type="number" min="0" max="700" value="${Math.round(position.y)}"></label>
      </div>
    </div>`).join('');
  return `
    <div class="spread-editor">
      ${editingBuiltin ? '<p class="spread-editor-note">当前修改会作为你的本地内置版本保存，可用于之后的新会话；原始预设仍可随时恢复。</p>' : ''}
      <div class="form-grid spread-meta-grid">
        <label class="form-field"><span>牌阵名称</span><input id="spread-draft-name" type="text" maxlength="50" value="${escapeHtml(draft.name)}" placeholder="例如：三段式事业复盘" ${editingBuiltin ? 'readonly' : ''}></label>
        <label class="form-field"><span>分类</span><input id="spread-draft-category" type="text" maxlength="30" value="${escapeHtml(draft.category || '自定义')}" placeholder="自定义" ${editingBuiltin ? 'readonly' : ''}></label>
        <label class="form-field"><span>难度</span><select id="spread-draft-difficulty">${['入门', '进阶', '高级', '自定义'].map((item) => `<option value="${item}" ${draft.difficulty === item ? 'selected' : ''}>${item}</option>`).join('')}</select></label>
        <label class="form-field span-2"><span>用途与说明</span><textarea id="spread-draft-description" rows="2" maxlength="800" placeholder="这个牌阵适合回答什么问题？">${escapeHtml(draft.description)}</textarea></label>
        <label class="form-field span-2"><span>解读思路 <small>可选 · 会进入 AI 提示词</small></span><textarea id="spread-draft-reading-approach" rows="3" maxlength="2000" placeholder="记录你解读这个牌阵的技巧，例如：先看整体元素是否失衡，再按阅读次序找转折点，最后核对客户问题中的具体行动。">${escapeHtml(draft.readingApproach || '')}</textarea></label>
      </div>
      <div class="spread-editor-head"><span class="eyebrow">牌位与注释</span><small>建议 1-12 个牌位 · 保存后可直接在画布拖动</small></div>
      <div class="spread-editor-positions">${rows}</div>
    </div>`;
}

function readSpreadEditor() {
  const draft = runtime.spreadDraft || createBlankSpreadDraft();
  const rows = [...dom.modalRoot.querySelectorAll('.spread-position-editor')];
  draft.name = dom.modalRoot.querySelector('#spread-draft-name')?.value.trim() || '';
  draft.category = dom.modalRoot.querySelector('#spread-draft-category')?.value.trim() || '自定义';
  draft.difficulty = dom.modalRoot.querySelector('#spread-draft-difficulty')?.value || '自定义';
  draft.description = dom.modalRoot.querySelector('#spread-draft-description')?.value.trim() || '';
  draft.readingApproach = dom.modalRoot.querySelector('#spread-draft-reading-approach')?.value.trim() || '';
  draft.positions = rows.map((row, index) => {
    const value = (field) => row.querySelector(`[data-field="${field}"]`)?.value || '';
    const x = Number(value('x'));
    const y = Number(value('y'));
    return {
      order: index + 1,
      label: value('label').trim() || `位置 ${index + 1}`,
      description: value('description').trim() || '观察这张牌如何回应当前问题。',
      readingGuide: value('readingGuide').trim() || '先描述第一印象，再回到客户的问题。',
      x: Number.isFinite(x) ? Math.max(0, Math.min(1000, x)) : 500,
      y: Number.isFinite(y) ? Math.max(0, Math.min(700, y)) : 350,
      rotation: value('rotation') === '90' ? 90 : 0
    };
  });
  runtime.spreadDraft = draft;
  return draft;
}

function addSpreadPosition() {
  const draft = readSpreadEditor();
  if (draft.positions.length >= 12) {
    toast('演示版最多支持 12 个牌位。', 'error');
    return;
  }
  draft.positions.push({
    order: draft.positions.length + 1,
    label: `位置 ${draft.positions.length + 1}`,
    description: '说明这个位置在本次咨询中负责观察什么。',
    readingGuide: '先描述第一印象，再回到客户的问题。',
    ...nextOpenCanvasPosition(draft.positions), rotation: 0
  });
  runtime.spreadDraft = draft;
  dom.modalRoot.querySelector('.modal-body').innerHTML = renderSpreadEditorBody();
}

function removeSpreadPosition(index) {
  const draft = readSpreadEditor();
  if (draft.positions.length <= 1) return;
  draft.positions.splice(index, 1);
  draft.positions.forEach((position, order) => { position.order = order + 1; });
  runtime.spreadDraft = draft;
  dom.modalRoot.querySelector('.modal-body').innerHTML = renderSpreadEditorBody();
}

function autoLayoutSpreadEditor() {
  const draft = readSpreadEditor();
  autoLayout(draft.positions);
  runtime.spreadDraft = draft;
  dom.modalRoot.querySelector('.modal-body').innerHTML = renderSpreadEditorBody();
  toast('已按阅读次序自动排布牌位。');
}

function saveSpreadEditor() {
  const draft = readSpreadEditor();
  if (!draft.name) {
    toast('请先填写牌阵名称。', 'error');
    dom.modalRoot.querySelector('#spread-draft-name')?.focus();
    return;
  }
  if (!draft.positions.length) {
    toast('牌阵至少需要一个牌位。', 'error');
    return;
  }
  draft.positions.forEach((position, index) => { position.order = index + 1; });
  const editingBuiltin = draft.custom === false;
  let spread;
  if (editingBuiltin) {
    const base = runtime.builtinDefaults.find((item) => item.id === draft.id);
    if (!base) {
      toast('找不到这个内置牌阵，无法保存。', 'error');
      return;
    }
    const override = cloneSpread({
      ...draft,
      id: base.id,
      name: base.name,
      category: base.category,
      custom: false
    });
    override.cardCount = override.positions.length;
    store.spreadOverrides = { ...store.spreadOverrides, [base.id]: override };
    applyBuiltinSpreadOverrides();
    spread = runtime.builtinSpreads.find((item) => item.id === base.id) || override;
  } else {
    spread = cloneSpread({ ...draft, custom: true });
    spread.custom = true;
    spread.cardCount = spread.positions.length;
    const existingIndex = store.customSpreads.findIndex((item) => item.id === spread.id);
    if (existingIndex >= 0) store.customSpreads.splice(existingIndex, 1, spread);
    else store.customSpreads.unshift(spread);
  }
  const session = activeSession();
  if (syncSessionSpread(session, spread)) {
    addEvent(session, 'spread', editingBuiltin ? '更新内置牌阵布局与注释' : '更新自定义牌阵');
  }
  persist();
  runtime.spreadDraft = null;
  closeModal();
  runtime.sidebarTab = 'spreads';
  runtime.selectedPosition = session ? firstEmptyPosition(session) : null;
  renderAll();
  toast(editingBuiltin ? `内置牌阵“${spread.name}”已保存，可在列表中恢复默认。` : `牌阵“${spread.name}”已保存。`, 'success');
}

async function restoreBuiltinSpreadById(id) {
  if (blockedByStream()) return;
  const base = runtime.builtinDefaults.find((item) => item.id === id);
  if (!base || !hasSpreadOverride(id)) return;
  const ok = await confirmDialog({
    title: '恢复内置牌阵默认布局',
    message: `恢复“${base.name}”的原始牌位与注释？`,
    detail: '你的本地修改会被移除。当前正在使用该牌阵的会话会同步回默认布局，已经放置的牌会按顺序保留。',
    confirmText: '恢复默认'
  });
  if (!ok) return;
  const spreadOverrides = { ...store.spreadOverrides };
  delete spreadOverrides[id];
  store.spreadOverrides = spreadOverrides;
  applyBuiltinSpreadOverrides();
  const spread = runtime.builtinSpreads.find((item) => item.id === id) || base;
  const session = activeSession();
  if (syncSessionSpread(session, spread)) {
    addEvent(session, 'spread', `恢复“${spread.name}”默认布局`);
  }
  persist();
  renderAll();
  toast(`“${spread.name}”已恢复默认。`, 'success');
}

async function deleteSpreadById(id) {
  const spread = store.customSpreads.find((item) => item.id === id);
  if (!spread) return;
  const ok = await confirmDialog({
    title: '删除自定义牌阵',
    message: `确定删除“${spread.name}”吗？`,
    detail: '已经使用该牌阵保存的历史会话不会受影响。',
    confirmText: '删除',
    danger: true
  });
  if (!ok) return;
  store.customSpreads = store.customSpreads.filter((item) => item.id !== id);
  persist();
  renderAll();
  toast('自定义牌阵已删除。', 'success');
}

function writeSlot(session, index, cardId, options = {}) {
  if (!runtime.cardMap.has(cardId)) return false;
  const duplicate = session.slots.findIndex((slot, slotIndex) => slot?.cardId === cardId && slotIndex !== index);
  if (duplicate >= 0) {
    toast(`这张牌已经位于第 ${duplicate + 1} 位。`, 'error');
    return false;
  }
  session.slots[index] = {
    position: index,
    cardId,
    reversed: Boolean(options.reversed),
    source: options.source || 'manual',
    locked: Boolean(options.locked),
    at: new Date().toISOString()
  };
  session.interpretation = null;
  return true;
}

function fillSlot(index, cardId, options = {}) {
  const session = activeSession();
  const spread = activeSpread();
  if (!session || !spread.positions[index]) return false;
  const existing = session.slots[index];
  if (existing?.locked && !options.force) {
    toast('这个牌位已锁定，请先解锁。', 'error');
    return false;
  }
  if (!writeSlot(session, index, cardId, options)) return false;
  runtime.selectedPosition = index;
  runtime.previewCardId = null;
  runtime.previewOrientation = 'upright';
  runtime.inspectorTab = 'card';
  touchSession(session);
  if (!options.defer) {
    addEvent(session, 'card', `第 ${index + 1} 位放入 ${runtime.cardMap.get(cardId)?.name}（${orientationLabel(options.reversed)}）`);
    persist();
    renderAll();
  }
  return true;
}

function selectPosition(index) {
  const session = activeSession();
  if (!session || !session.spreadSnapshot.positions[index]) return;
  runtime.selectedPosition = index;
  runtime.previewCardId = null;
  runtime.inspectorTab = 'card';
  renderStage();
  renderGuide();
  renderLibrary();
  renderInspector();
  openInspectorOnMobile();
}

function selectSession(id) {
  if (blockedByStream()) return;
  const session = store.sessions.find((item) => item.id === id);
  if (!session) return;
  store.activeSessionId = id;
  persist();
  runtime.selectedPosition = session.slots.findIndex(Boolean);
  if (runtime.selectedPosition < 0) runtime.selectedPosition = 0;
  runtime.previewCardId = null;
  runtime.previewOrientation = 'upright';
  runtime.inspectorTab = 'card';
  runtime.sidebarTab = 'sessions';
  renderAll(true);
  closeMobilePanels();
  document.querySelector('.workspace')?.scrollTo({ top: 0, behavior: 'smooth' });
}

function newSession() {
  if (blockedByStream()) return;
  const currentSpread = activeSpread();
  const spread = findSpread(currentSpread.id) || currentSpread;
  const session = createSession(spread);
  store.sessions.unshift(session);
  store.activeSessionId = session.id;
  runtime.selectedPosition = 0;
  runtime.previewCardId = null;
  runtime.inspectorTab = 'card';
  runtime.sidebarTab = 'sessions';
  addEvent(session, 'created', `使用“${spread.name}”新建会话`);
  persist();
  renderAll(true);
  closeMobilePanels();
  requestAnimationFrame(() => dom.clientAlias.focus());
  toast('已新建咨询会话。', 'success');
}

async function deleteSessionById(id) {
  if (blockedByStream()) return;
  const session = store.sessions.find((item) => item.id === id);
  if (!session) return;
  const ok = await confirmDialog({
    title: '删除咨询会话',
    message: `删除“${session.clientAlias || '未命名客户'}”的这场会话？`,
    detail: '会话中的备注、牌面与 AI 对话将一起删除，且无法撤销。',
    confirmText: '删除会话',
    danger: true
  });
  if (!ok) return;
  store.sessions = store.sessions.filter((item) => item.id !== id);
  if (store.activeSessionId === id) {
    store.activeSessionId = store.sessions[0]?.id || null;
    ensureSession();
  }
  persist();
  const active = activeSession();
  runtime.selectedPosition = active ? Math.max(0, active.slots.findIndex(Boolean)) : null;
  renderAll(true);
  toast('会话已删除。', 'success');
}

function toggleSessionStatus() {
  const session = activeSession();
  if (!session) return;
  session.status = session.status === 'done' ? 'active' : 'done';
  addEvent(session, 'status', session.status === 'done' ? '将会话标记为已归档' : '重新打开会话');
  touchSession(session);
  persist();
  renderFields();
  renderSidebar();
  toast(session.status === 'done' ? '会话已归档。' : '会话已重新打开。', 'success');
}

async function useSpreadById(id) {
  if (blockedByStream()) return;
  const spread = findSpread(id);
  const session = activeSession();
  if (!spread || !session) return;
  if (session.spreadId === id && session.spreadSnapshot?.positions?.length === spread.positions.length) {
    toast('当前会话已经在使用这个牌阵。');
    return;
  }
  const hasCards = filledSlots(session).length > 0;
  if (hasCards) {
    const ok = await confirmDialog({
      title: '切换牌阵',
      message: `切换到“${spread.name}”？`,
      detail: '当前牌面与已生成的解读会被清空；会话备注和对话记录会保留。',
      confirmText: '切换并清空牌面'
    });
    if (!ok) return;
  }
  session.spreadId = spread.id;
  session.spreadSnapshot = cloneSpread(spread);
  session.slots = Array.from({ length: spread.positions.length }, () => null);
  session.interpretation = null;
  session.drawMode = 'manual';
  addEvent(session, 'spread', `切换为“${spread.name}”`);
  touchSession(session);
  runtime.selectedPosition = 0;
  runtime.previewCardId = null;
  runtime.inspectorTab = 'card';
  persist();
  renderAll();
  closeMobilePanels();
  toast(`已切换到“${spread.name}”。`, 'success');
}

async function randomFill() {
  if (blockedByStream()) return;
  const session = activeSession();
  const spread = activeSpread();
  if (!session || !spread.positions.length) return;
  let targets = session.slots.map((slot, index) => (slot ? null : index)).filter((index) => index !== null);
  let replaceAll = false;
  if (!targets.length) {
    const ok = await confirmDialog({
      title: '重新随机填充',
      message: '所有牌位都已有牌，是否重新抽牌并替换全部牌面？',
      detail: '已锁定的牌也会被替换，当前解读会失效。',
      confirmText: '重新抽牌'
    });
    if (!ok) return;
    targets = spread.positions.map((_, index) => index);
    replaceAll = true;
  }
  const existingIds = replaceAll ? [] : filledSlots(session).map((slot) => slot.cardId);
  try {
    const payload = await apiDrawCards(targets.length, existingIds, runtime.settings.reversalProbability);
    if (replaceAll) session.slots = session.slots.map(() => null);
    payload.cards.forEach((drawn, offset) => {
      writeSlot(session, targets[offset], drawn.cardId, { reversed: drawn.reversed, source: 'random' });
    });
    session.drawMode = 'manual';
    addEvent(session, 'draw', `随机填充 ${payload.cards.length} 张牌`);
    touchSession(session);
    runtime.selectedPosition = targets[0];
    runtime.previewCardId = null;
    runtime.inspectorTab = 'card';
    persist();
    renderAll();
    toast(`已随机填充 ${payload.cards.length} 张牌。`, 'success');
  } catch (error) {
    toast(error.message, 'error');
  }
}

function quickCardResults() {
  const query = (runtime.quickPick?.query || '').trim().toLowerCase();
  return runtime.cards.filter((card) => {
    if (!query) return true;
    return [card.name, card.en, ...(card.keywords?.upright || []), ...(card.keywords?.reversed || [])]
      .join(' ').toLowerCase().includes(query);
  });
}

function renderQuickResults() {
  const target = dom.modalRoot.querySelector('#quick-results');
  if (!target || !runtime.quickPick) return;
  const cards = quickCardResults();
  target.innerHTML = cards.length
    ? cards.map((card) => `<button type="button" class="quick-card" data-action="quick-choose" data-card-id="${escapeHtml(card.id)}">${miniCard(card)}</button>`).join('')
    : '<div class="library-empty">没有匹配的牌。</div>';
}

function renderQuickPickBody() {
  const session = activeSession();
  const spread = activeSpread();
  const positions = spread.positions.map((position, index) => {
    const slot = session.slots[index];
    const card = cardForSlot(slot);
    return `<button type="button" class="quick-position ${runtime.quickPick.position === index ? 'is-active' : ''}" data-action="quick-position" data-position="${index}">
      <span class="order-badge">${position.order}</span><strong>${escapeHtml(position.label)}</strong>
      <small>${card ? `${escapeHtml(card.name)} · ${orientationLabel(slot.reversed)}` : '空位'}</small>
    </button>`;
  }).join('');
  return `
    <div class="quick-pick">
      <div class="quick-position-grid">${positions}</div>
      <div class="quick-toolbar">
        <label class="quick-search"><span>⌕</span><input id="quick-search" type="search" value="${escapeHtml(runtime.quickPick.query)}" placeholder="搜索 78 张牌，选择后立即放入" autocomplete="off"></label>
        <div class="quick-orientation" role="group" aria-label="正逆位">
          <button type="button" class="${!runtime.quickPick.reversed ? 'is-active' : ''}" data-action="quick-orientation" data-value="upright">正位</button>
          <button type="button" class="${runtime.quickPick.reversed ? 'is-active' : ''}" data-action="quick-orientation" data-value="reversed">逆位</button>
        </div>
      </div>
      <div class="quick-results" id="quick-results"></div>
    </div>`;
}

function openQuickFill() {
  const session = activeSession();
  if (!session) return;
  const target = targetPosition() ?? 0;
  runtime.quickPick = { position: target, reversed: false, query: '' };
  openModal({
    title: '快速录入一张牌',
    subtitle: '选择牌位与方向，再点选实体牌',
    wide: true,
    content: renderQuickPickBody(),
    footer: '<button class="btn btn-ghost" type="button" data-action="close-modal">关闭</button>'
  });
  renderQuickResults();
}

function setQuickPosition(index) {
  if (!runtime.quickPick) return;
  runtime.quickPick.position = index;
  dom.modalRoot.querySelectorAll('.quick-position').forEach((button) => {
    button.classList.toggle('is-active', Number(button.dataset.position) === index);
  });
}

function setQuickOrientation(value) {
  if (!runtime.quickPick) return;
  runtime.quickPick.reversed = value === 'reversed';
  dom.modalRoot.querySelectorAll('.quick-orientation button').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.value === value);
  });
}

function quickChoose(cardId) {
  if (!runtime.quickPick) return;
  const index = runtime.quickPick.position;
  const reversed = runtime.quickPick.reversed;
  const success = fillSlot(index, cardId, { reversed, source: 'manual' });
  if (success) {
    closeModal();
    toast(`已放入第 ${index + 1} 位。`, 'success');
  }
}

function removeSlot(index) {
  const session = activeSession();
  const slot = session?.slots[index];
  if (!slot) return;
  if (slot.locked) {
    toast('牌位已锁定，请先解锁。', 'error');
    return;
  }
  session.slots[index] = null;
  session.interpretation = null;
  addEvent(session, 'card', `移除第 ${index + 1} 位的牌`);
  touchSession(session);
  persist();
  renderAll();
  toast('牌已移除。');
}

function toggleReverse(index) {
  const session = activeSession();
  const slot = session?.slots[index];
  if (!slot) return;
  if (slot.locked) {
    toast('牌位已锁定，请先解锁。', 'error');
    return;
  }
  slot.reversed = !slot.reversed;
  session.interpretation = null;
  touchSession(session);
  persist();
  renderStage();
  renderGuide();
  renderInspector();
}

function toggleLock(index) {
  const session = activeSession();
  const slot = session?.slots[index];
  if (!slot) return;
  slot.locked = !slot.locked;
  touchSession(session);
  persist();
  renderStage();
  renderInspector();
  toast(slot.locked ? '牌位已锁定。' : '牌位已解锁。');
}

async function clearSlots() {
  if (blockedByStream()) return;
  const session = activeSession();
  if (!session || !filledSlots(session).length) {
    toast('当前牌阵没有可清空的牌。');
    return;
  }
  const ok = await confirmDialog({
    title: '清空当前牌面',
    message: '确定移除牌阵中的所有牌吗？',
    detail: '备注与 AI 对话会保留，但已生成的牌阵解读会失效。',
    confirmText: '清空牌面',
    danger: true
  });
  if (!ok) return;
  resetSlots(session);
  session.drawMode = 'manual';
  addEvent(session, 'draw', '清空当前牌面');
  touchSession(session);
  runtime.selectedPosition = 0;
  runtime.previewCardId = null;
  persist();
  renderAll();
  toast('牌面已清空。');
}

function previewCardById(cardId) {
  if (!runtime.cardMap.has(cardId)) return;
  runtime.previewCardId = cardId;
  runtime.previewOrientation = 'upright';
  runtime.inspectorTab = 'card';
  renderLibrary();
  renderInspector();
  openInspectorOnMobile();
}

function clearPreview() {
  runtime.previewCardId = null;
  runtime.previewOrientation = 'upright';
  renderLibrary();
  renderInspector();
}

function insertPreviewCard() {
  const session = activeSession();
  const spread = activeSpread();
  if (!runtime.previewCardId) return;
  const target = targetPosition();
  if (target === null || !session.slots[target]) {
    if (target === null && session.slots.every(Boolean)) {
      toast('请先选择一个要替换的牌位。', 'error');
      return;
    }
  }
  const index = target ?? runtime.selectedPosition ?? 0;
  if (session.slots[index]?.locked) {
    toast('目标牌位已锁定，请先解锁。', 'error');
    return;
  }
  const cardId = runtime.previewCardId;
  const reversed = runtime.previewOrientation === 'reversed';
  if (fillSlot(index, cardId, { reversed, source: 'manual' })) {
    toast(`已将 ${runtime.cardMap.get(cardId).name} 放入第 ${spread.positions[index].order} 位。`, 'success');
  }
}

function insertFirstSearchResult(reversed = false) {
  const cards = filteredCards();
  if (!cards.length) {
    toast('没有可放入的搜索结果。', 'error');
    return;
  }
  const index = targetPosition();
  if (index === null) {
    toast('牌阵已满，请先选择一个要替换的牌位。', 'error');
    return;
  }
  fillSlot(index, cards[0].id, { reversed, source: 'manual' });
  dom.librarySearch.select();
}

function setOrientation(value) {
  const reversed = value === 'reversed';
  if (runtime.previewCardId) {
    runtime.previewOrientation = reversed ? 'reversed' : 'upright';
    renderInspector();
    return;
  }
  const session = activeSession();
  const slot = session?.slots[runtime.selectedPosition];
  if (!slot) return;
  if (slot.locked) {
    toast('牌位已锁定，请先解锁。', 'error');
    return;
  }
  if (slot.reversed === reversed) return;
  slot.reversed = reversed;
  session.interpretation = null;
  touchSession(session);
  persist();
  renderStage();
  renderGuide();
  renderInspector();
}

async function agentDraw() {
  if (blockedByStream()) return;
  const session = activeSession();
  if (!session) return;
  const planningText = [session.question, session.notes].filter(Boolean).join('\n');
  let plan;
  try {
    plan = await planAgent(planningText);
  } catch (error) {
    toast(`Agent 无法生成方案：${error.message}`, 'error');
    return;
  }
  const suggested = findSpread(plan.spreadId) || runtime.builtinSpreads.find((item) => item.id === 'timeline');
  if (!suggested) return;
  const currentName = session.spreadSnapshot?.name || '当前牌阵';
  const hasCards = filledSlots(session).length > 0;
  const detailParts = [
    `推荐依据：${plan.reason}`,
    `将使用“${suggested.name}”，共 ${suggested.positions.length} 张牌。`,
    hasCards ? `当前“${currentName}”中的牌会被替换。` : '牌面由本地安全随机数生成，Agent 不会编造牌面。'
  ];
  const ok = await confirmDialog({
    title: `Agent 建议 · ${suggested.name}`,
    message: `针对这个问题，Agent 建议使用“${suggested.name}”。`,
    detail: detailParts.join('\n'),
    confirmText: '按此方案抽牌'
  });
  if (!ok) return;
  try {
    const payload = await apiDrawCards(suggested.positions.length, [], runtime.settings.reversalProbability);
    session.spreadId = suggested.id;
    session.spreadSnapshot = cloneSpread(suggested);
    session.slots = Array.from({ length: suggested.positions.length }, () => null);
    payload.cards.forEach((drawn, index) => {
      writeSlot(session, index, drawn.cardId, { reversed: drawn.reversed, source: 'agent' });
    });
    session.drawMode = 'agent';
    session.status = 'active';
    addEvent(session, 'agent', `Agent 选用“${suggested.name}”并抽取 ${payload.cards.length} 张牌`);
    touchSession(session);
    runtime.selectedPosition = 0;
    runtime.previewCardId = null;
    runtime.inspectorTab = 'reading';
    runtime.sidebarTab = 'sessions';
    persist();
    renderAll();
    openInspectorOnMobile();
    toast(`Agent 已完成抽牌：${suggested.name}。`, 'success');
  } catch (error) {
    toast(error.message, 'error');
  }
}

function buildSessionContext(session, history = session.messages) {
  const spread = session.spreadSnapshot;
  return {
    alias: session.clientAlias,
    question: session.question,
    notes: session.notes,
    spread: {
      name: spread.name,
      description: spread.description,
      readingApproach: spread.readingApproach,
      positions: spread.positions
    },
    slots: session.slots
      .map((slot, index) => (slot ? { ...slot, position: index } : null))
      .filter(Boolean),
    messages: history.map((message) => ({ role: message.role, content: message.content }))
  };
}

function updateStreamingBubble() {
  const content = document.querySelector('#streaming-bubble .chat-content');
  if (!content || !runtime.streaming) return;
  const label = document.querySelector('#streaming-bubble .chat-meta span');
  if (label) {
    label.textContent = runtime.streaming.fallback
      ? '模型不可用 · 正在生成本地解读'
      : (runtime.streaming.mode === 'reading' ? '正在整理牌阵' : '正在思考');
  }
  content.innerHTML = runtime.streaming.content
    ? `${renderMarkdown(runtime.streaming.content)}<span class="stream-caret"></span>`
    : '<span class="typing-indicator"><i></i><i></i><i></i></span>';
  scrollChat();
}

function stopStreaming() {
  if (!runtime.streaming) return;
  runtime.streaming.stopped = true;
  runtime.abortController?.abort();
  const meta = document.querySelector('#streaming-bubble .chat-meta span');
  if (meta) meta.textContent = '正在停止…';
}

async function runInterpretation({ mode, message = '', history = [] }) {
  const session = activeSession();
  if (!session) return;
  runtime.inspectorTab = 'reading';
  runtime.streaming = { mode, content: '', model: '', local: false, stopped: false, fallback: false, fallbackNote: '' };
  runtime.abortController = new AbortController();
  const context = buildSessionContext(session, history);
  renderInspector();
  scrollChat();
  let finalError = '';
  try {
    const text = await streamInterpret({
      config: runtime.settings,
      mode,
      message,
      context,
      signal: runtime.abortController.signal,
      onMeta: (meta) => {
        if (!runtime.streaming) return;
        runtime.streaming.model = meta.model || '';
        runtime.streaming.local = Boolean(meta.local);
        runtime.streaming.fallback = Boolean(meta.fallback);
        runtime.streaming.fallbackNote = meta.note || '';
        if (runtime.streaming.fallback) updateStreamingBubble();
      },
      onDelta: (delta) => {
        if (!runtime.streaming) return;
        runtime.streaming.content += delta;
        updateStreamingBubble();
      }
    });
    if (runtime.streaming && text && !runtime.streaming.content) runtime.streaming.content = text;
  } catch (error) {
    finalError = error.name === 'AbortError' ? '' : (error.message || '生成中断');
  }
  if (!runtime.streaming) return;
  const stream = runtime.streaming;
  runtime.streaming = null;
  runtime.abortController = null;
  const text = stream.content.trim();
  if (stream.stopped && !text) {
    renderInspector();
    toast('已停止生成。');
    return;
  }
  let content = text;
  if (!content) content = `解读中断：${finalError || '未收到模型返回内容。'}`;
  else if (finalError) content += `\n\n> 生成中断：${finalError}`;
  if (stream.fallback && content) {
    content += `\n\n> 自动回退说明：${stream.fallbackNote || '模型服务暂不可用，本次已改用本地结构化解读。'}`;
  }
  const now = new Date().toISOString();
  const assistantMessage = {
    id: uid('message'),
    role: 'assistant',
    content,
    kind: mode === 'reading' ? 'reading' : 'chat',
    at: now
  };
  session.messages = [...session.messages, assistantMessage].slice(-100);
  if (mode === 'reading') {
    session.interpretation = {
      text: content,
      model: stream.model || (stream.local ? '本地结构化解读' : runtime.settings.model || '模型'),
      local: stream.local,
      at: now
    };
  }
  addEvent(session, mode === 'reading' ? 'reading' : 'chat', finalError ? '解读生成中断' : '完成一次 AI 解读');
  touchSession(session);
  persist();
  renderInspector();
  renderSidebar();
  scrollChat(true);
  if (finalError) toast(`解读中断：${finalError}`, 'error');
  else if (stream.fallback) toast('模型暂不可用，已自动切换为本地解读。', 'info');
  else toast(mode === 'reading' ? '牌阵解读已保存。' : '回复已保存。', 'success');
}

async function generateReading() {
  if (blockedByStream()) return;
  const session = activeSession();
  if (!filledSlots(session).length) {
    runtime.inspectorTab = 'reading';
    renderInspector();
    toast('请先放入至少一张牌，再生成牌阵解读。', 'error');
    return;
  }
  await runInterpretation({ mode: 'reading', message: '', history: session.messages });
}

async function sendChat(value) {
  if (blockedByStream()) return;
  const message = String(value || '').trim();
  if (!message) return;
  const session = activeSession();
  if (!filledSlots(session).length) {
    toast('请先放入至少一张牌，再把问题带进对话。', 'error');
    return;
  }
  const history = [...session.messages];
  const userMessage = {
    id: uid('message'),
    role: 'user',
    content: message,
    kind: 'chat',
    at: new Date().toISOString()
  };
  session.messages = [...session.messages, userMessage].slice(-100);
  touchSession(session);
  persist();
  const input = document.getElementById('chat-input');
  if (input) input.value = '';
  await runInterpretation({ mode: 'chat', message, history });
}

function focusQuestion() {
  dom.question.focus();
  dom.question.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function toggleGuide() {
  runtime.guideOpen = !runtime.guideOpen;
  renderGuide();
  const button = document.querySelector('[data-action="toggle-guide"]');
  if (button) button.textContent = runtime.guideOpen ? '收起注释' : '牌位注释';
}

function toggleLibrary() {
  runtime.libraryOpen = !runtime.libraryOpen;
  renderLibrary();
}

function togglePresentation() {
  const presenting = document.body.classList.toggle('is-presenting');
  document.body.classList.remove('sidebar-open', 'inspector-open');
  if (dom.presentationBtn) dom.presentationBtn.textContent = presenting ? '退出展示' : '展示';
  toast(presenting ? '已进入客户展示模式，按 Esc 退出。' : '已退出展示模式。');
}

const actionHandlers = {
  'close-modal': () => closeModal(false),
  'modal-cancel': () => closeModal(false),
  'modal-confirm': () => closeModal(true),
  'open-settings': () => openSettings(),
  'save-settings': () => saveSettings(),
  'test-settings': () => testSettings(),
  'show-panel': () => {
    runtime.sidebarTab = 'sessions';
    renderSidebar();
  },
  'sidebar-tab': (element) => {
    runtime.sidebarTab = element.dataset.tab;
    renderSidebar();
  },
  'toggle-sidebar': () => {
    const open = document.body.classList.toggle('sidebar-open');
    if (open) document.body.classList.remove('inspector-open');
  },
  'toggle-inspector': () => {
    const open = document.body.classList.toggle('inspector-open');
    if (open) document.body.classList.remove('sidebar-open');
  },
  'close-mobile-panels': () => closeMobilePanels(),
  'new-session': () => newSession(),
  'select-session': (element) => selectSession(element.dataset.sessionId),
  'delete-session': () => deleteSessionById(activeSession()?.id),
  'delete-session-inline': (element) => deleteSessionById(element.dataset.sessionId),
  'toggle-session-status': () => toggleSessionStatus(),
  'use-spread': (element) => useSpreadById(element.dataset.spreadId),
  'create-custom-spread': () => openSpreadEditor(),
  'edit-spread': (element) => openSpreadEditor(findSpread(element.dataset.spreadId)),
  'duplicate-spread': (element) => openSpreadEditor(findSpread(element.dataset.spreadId), { asCopy: true }),
  'restore-spread-default': (element) => restoreBuiltinSpreadById(element.dataset.spreadId),
  'delete-spread': (element) => deleteSpreadById(element.dataset.spreadId),
  'spread-add-position': () => addSpreadPosition(),
  'spread-remove-position': (element) => removeSpreadPosition(Number(element.dataset.index)),
  'spread-auto-layout': () => autoLayoutSpreadEditor(),
  'save-spread': () => saveSpreadEditor(),
  'random-fill': () => randomFill(),
  'quick-fill': () => openQuickFill(),
  'toggle-guide': () => toggleGuide(),
  'toggle-library': () => toggleLibrary(),
  'clear-slots': () => clearSlots(),
  'select-slot': (element) => selectPosition(Number(element.dataset.position)),
  'toggle-reverse': (element) => toggleReverse(Number(element.dataset.position)),
  'toggle-lock': (element) => toggleLock(Number(element.dataset.position)),
  'remove-slot': (element) => removeSlot(Number(element.dataset.position)),
  'set-orientation': (element) => setOrientation(element.dataset.value),
  'preview-card': (element) => previewCardById(element.dataset.cardId),
  'clear-preview': () => clearPreview(),
  'insert-preview-card': () => insertPreviewCard(),
  'library-filter': (element) => {
    runtime.libraryFilter = element.dataset.filter;
    renderLibrary();
  },
  'inspector-tab': (element) => {
    if (element.dataset.tab === 'reading' && runtime.streaming) {
      runtime.inspectorTab = 'reading';
    } else {
      runtime.inspectorTab = element.dataset.tab;
    }
    renderInspector();
    if (runtime.inspectorTab === 'reading') requestAnimationFrame(() => scrollChat());
  },
  'open-reading-tab': () => {
    runtime.inspectorTab = 'reading';
    renderInspector();
    requestAnimationFrame(() => scrollChat());
  },
  'generate-reading': () => generateReading(),
  'stop-stream': () => stopStreaming(),
  'chat-suggestion': (element) => sendChat(element.dataset.text),
  'focus-question': () => focusQuestion(),
  'agent-draw': () => agentDraw(),
  'toggle-presentation': () => togglePresentation(),
  'quick-position': (element) => setQuickPosition(Number(element.dataset.position)),
  'quick-orientation': (element) => setQuickOrientation(element.dataset.value),
  'quick-choose': (element) => quickChoose(element.dataset.cardId)
};

function bindEvents() {
  document.addEventListener('click', async (event) => {
    if (Date.now() < runtime.suppressClickUntil && event.target.closest?.('.position-node')) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const actionElement = event.target.closest('[data-action]');
    if (!actionElement) {
      const node = event.target.closest('.position-node');
      if (node) {
        selectPosition(Number(node.dataset.position));
        return;
      }
      if (event.target.closest('[data-modal-backdrop]') && !event.target.closest('.modal-card')) {
        closeModal(false);
      }
      return;
    }
    const handler = actionHandlers[actionElement.dataset.action];
    if (!handler) return;
    event.preventDefault();
    try {
      await handler(actionElement, event);
    } catch (error) {
      console.error(error);
      toast(error.message || '操作失败，请稍后再试。', 'error');
    }
  });

  document.addEventListener('input', (event) => {
    const target = event.target;
    const session = activeSession();
    if (!session) return;
    if (target === dom.clientAlias) {
      session.clientAlias = target.value.slice(0, 40) || '未命名客户';
      touchSession(session);
      persist();
      renderHeader();
      return;
    }
    if (target === dom.question) {
      session.question = target.value.slice(0, 220);
      touchSession(session);
      persist();
      return;
    }
    if (target === dom.notes) {
      session.notes = target.value.slice(0, 5000);
      dom.notesCount.textContent = `${session.notes.length} 字`;
      touchSession(session);
      persist();
      return;
    }
    if (target === dom.librarySearch) {
      runtime.librarySearch = target.value;
      renderLibrary();
      return;
    }
    if (target.id === 'quick-search' && runtime.quickPick) {
      runtime.quickPick.query = target.value;
      renderQuickResults();
      return;
    }
    if (target.id === 'setting-reversal') {
      const label = dom.modalRoot.querySelector('#reversal-value');
      if (label) label.textContent = `${target.value}%`;
    }
  });

  document.addEventListener('blur', (event) => {
    if ([dom.clientAlias, dom.question, dom.notes].includes(event.target)) renderSidebar();
  }, true);

  document.addEventListener('change', (event) => {
    const target = event.target;
    if (target.id === 'setting-engine') {
      syncEngineFields();
      return;
    }
    if (target.id !== 'setting-preset') return;
    const presets = {
      deepseek: ['https://api.deepseek.com', 'deepseek-chat'],
      openai: ['https://api.openai.com/v1', 'gpt-4o-mini'],
      ollama: ['http://127.0.0.1:11434/v1', 'qwen2.5:7b']
    };
    const values = presets[target.value];
    if (!values) return;
    const base = dom.modalRoot.querySelector('#setting-base-url');
    const model = dom.modalRoot.querySelector('#setting-model');
    const key = dom.modalRoot.querySelector('#setting-api-key');
    if (base) base.value = values[0];
    if (model) model.value = values[1];
    if (key && target.value === 'ollama') key.value = '';
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (dom.modalRoot.children.length) {
        closeModal(false);
        return;
      }
      if (document.body.classList.contains('is-presenting')) {
        togglePresentation();
        return;
      }
      closeMobilePanels();
      return;
    }
    if (event.target === dom.librarySearch && event.key === 'Enter') {
      event.preventDefault();
      insertFirstSearchResult(event.shiftKey);
      return;
    }
    if (event.target.id === 'chat-input' && event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      document.getElementById('chat-form')?.requestSubmit();
      return;
    }
    const actionElement = event.target.closest?.('[data-action][role="button"]');
    if (actionElement && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      actionElement.click();
    }
  });

  document.addEventListener('submit', (event) => {
    if (event.target.id !== 'chat-form') return;
    event.preventDefault();
    const input = event.target.querySelector('#chat-input');
    sendChat(input?.value || '');
  });

  document.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0 || runtime.dragState) return;
    const node = event.target.closest?.('.position-node');
    if (!node || !dom.stage.contains(node) || event.target.closest('.slot-action')) return;
    const session = activeSession();
    const spread = activeSpread();
    const index = Number(node.dataset.position);
    const position = spread.positions[index];
    if (!session || !position) return;
    const rect = dom.stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const pointerX = (event.clientX - rect.left) / rect.width * 1000;
    const pointerY = (event.clientY - rect.top) / rect.height * 700;
    runtime.dragState = {
      pointerId: event.pointerId,
      node,
      index,
      session,
      spread,
      offsetX: position.x - pointerX,
      offsetY: position.y - pointerY,
      startClientX: event.clientX,
      startClientY: event.clientY,
      moved: false
    };
    try {
      node.setPointerCapture?.(event.pointerId);
    } catch {
      // Document-level pointer listeners still keep the drag usable.
    }
  });

  document.addEventListener('pointermove', (event) => {
    const drag = runtime.dragState;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.moved) {
      const distance = Math.hypot(event.clientX - drag.startClientX, event.clientY - drag.startClientY);
      if (distance < 4) return;
      drag.moved = true;
      drag.node.classList.add('is-dragging', 'is-selected');
      dom.stage.querySelectorAll('.position-node.is-selected').forEach((node) => {
        if (node !== drag.node) node.classList.remove('is-selected');
      });
      document.body.classList.add('is-dragging-position');
      runtime.selectedPosition = drag.index;
      runtime.previewCardId = null;
      runtime.inspectorTab = 'card';
    }
    const rect = dom.stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    event.preventDefault();
    const position = drag.spread.positions[drag.index];
    const bounds = dragBoundsFor(drag.node, rect);
    const pointerX = (event.clientX - rect.left) / rect.width * 1000;
    const pointerY = (event.clientY - rect.top) / rect.height * 700;
    position.x = Math.round(clampCanvasValue(pointerX + drag.offsetX, bounds.minX, bounds.maxX));
    position.y = Math.round(clampCanvasValue(pointerY + drag.offsetY, bounds.minY, bounds.maxY));
    drag.node.style.left = `${(position.x / 10).toFixed(2)}%`;
    drag.node.style.top = `${(position.y / 7).toFixed(2)}%`;
    updateStageConnections(drag.index, drag.spread);
    persistSpreadPosition(drag.spread, drag.index);
    queueLayoutPersist(drag.session);
  });

  document.addEventListener('pointerup', finishPositionDrag);
  document.addEventListener('pointercancel', finishPositionDrag);

  document.addEventListener('dragstart', (event) => {
    const item = event.target.closest('.library-card[data-card-id]');
    if (!item) return;
    event.dataTransfer.effectAllowed = 'copy';
    event.dataTransfer.setData('text/plain', item.dataset.cardId);
    item.classList.add('is-dragging');
  });

  document.addEventListener('dragend', (event) => {
    event.target.closest?.('.library-card')?.classList.remove('is-dragging');
    document.querySelectorAll('.position-node.is-drop-target').forEach((node) => node.classList.remove('is-drop-target'));
  });

  document.addEventListener('dragover', (event) => {
    const node = event.target.closest('.position-node');
    if (!node) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    document.querySelectorAll('.position-node.is-drop-target').forEach((item) => {
      if (item !== node) item.classList.remove('is-drop-target');
    });
    node.classList.add('is-drop-target');
  });

  document.addEventListener('dragleave', (event) => {
    const node = event.target.closest('.position-node');
    if (node && !node.contains(event.relatedTarget)) node.classList.remove('is-drop-target');
  });

  document.addEventListener('drop', (event) => {
    const node = event.target.closest('.position-node');
    if (!node) return;
    event.preventDefault();
    node.classList.remove('is-drop-target');
    const cardId = event.dataTransfer.getData('text/plain');
    const index = Number(node.dataset.position);
    if (!cardId) return;
    fillSlot(index, cardId, { reversed: event.altKey, source: 'manual' });
    if (event.altKey) toast('已按 Alt 键放入逆位。');
  });

  window.addEventListener('beforeunload', () => persist());
}

function createMobileScrim() {
  const scrim = document.createElement('button');
  scrim.type = 'button';
  scrim.className = 'mobile-scrim';
  scrim.dataset.action = 'close-mobile-panels';
  scrim.setAttribute('aria-label', '关闭侧栏');
  document.body.append(scrim);
}

async function init() {
  createMobileScrim();
  bindEvents();
  try {
    const [cardsResponse, spreadsResponse, statusResponse] = await Promise.all([
      getCards(),
      getSpreads(),
      getStatus().catch(() => null)
    ]);
    runtime.cards = cardsResponse.cards || [];
    runtime.cardMap = new Map(runtime.cards.map((card) => [card.id, card]));
    runtime.builtinDefaults = (spreadsResponse.spreads || []).map((spread) => cloneSpread({ ...spread, custom: false }));
    applyBuiltinSpreadOverrides();
    if (backfillSessionReadingApproaches()) persist();
    runtime.status = statusResponse;
    if (statusResponse && (statusResponse.modelConfigured || statusResponse.localProviderAvailable)) {
      if (!runtime.settings.baseUrl) runtime.settings.baseUrl = statusResponse.baseUrl || '';
      if (!runtime.settings.model) runtime.settings.model = statusResponse.model || '';
      store.settings = { ...runtime.settings };
      persist();
    }
    const session = ensureSession();
    runtime.selectedPosition = session.slots.findIndex(Boolean);
    if (runtime.selectedPosition < 0) runtime.selectedPosition = 0;
    runtime.inspectorTab = 'card';
    runtime.guideOpen = true;
    runtime.libraryOpen = true;
    renderAll(true);
    const guideButton = document.querySelector('[data-action="toggle-guide"]');
    if (guideButton) guideButton.textContent = '收起注释';
    document.body.classList.add('is-ready');
  } catch (error) {
    console.error(error);
    document.querySelector('.workspace').innerHTML = `
      <div class="fatal-error">
        <span class="empty-seal">!</span>
        <h2>工作台未能载入</h2>
        <p>${escapeHtml(error.message || '无法读取牌库或牌阵数据。')}</p>
        <button class="btn btn-gold" type="button" onclick="location.reload()">重新载入</button>
      </div>`;
  }
}

init();
