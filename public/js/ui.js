const SUIT_LABELS = {
  wands: '权杖',
  cups: '圣杯',
  swords: '宝剑',
  pentacles: '星币',
  major: '大阿卡纳'
};

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function orientationLabel(reversed) {
  return reversed ? '逆位' : '正位';
}

export function suitLabel(card) {
  return SUIT_LABELS[card?.arcana === 'major' ? 'major' : card?.suit] || '塔罗';
}

export function sourceLabel(source) {
  return { manual: '手选', random: '随机', agent: 'Agent' }[source] || '手选';
}

export function cardFace(card, options = {}) {
  if (!card) return '';
  const reversed = Boolean(options.reversed);
  const locked = Boolean(options.locked);
  const suitClass = card.arcana === 'major' ? 'major' : card.suit || 'major';
  const className = ['card-face', `suit-${suitClass}`, reversed ? 'is-reversed' : ''].filter(Boolean).join(' ');
  return `
    <div class="${className}">
      ${reversed ? '<span class="reversed-flag">逆</span>' : ''}
      ${locked ? '<span class="locked-flag" aria-label="已锁定">◇</span>' : ''}
      <div class="card-ornament">
        <span class="card-rank">${escapeHtml(card.rank || '')}</span>
        <span class="card-glyph" aria-hidden="true">${escapeHtml(card.glyph || '✦')}</span>
        <span class="card-name">${escapeHtml(card.name)}</span>
        <span class="card-en">${escapeHtml(card.en)}</span>
      </div>
    </div>`;
}

export function miniCard(card, options = {}) {
  if (!card) return '';
  const reversed = Boolean(options.reversed);
  const suitClass = card.arcana === 'major' ? 'major' : card.suit || 'major';
  return `
    <span class="mini-card suit-${suitClass} ${reversed ? 'is-reversed' : ''}">
      <span class="mini-glyph">${escapeHtml(card.glyph || '✦')}</span>
      <span class="mini-text">${escapeHtml(card.name)}<small>${reversed ? '逆位' : '正位'}</small></span>
    </span>`;
}

function inlineMarkdown(value) {
  return escapeHtml(value)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

export function renderMarkdown(value) {
  const lines = String(value || '').replace(/\r/g, '').split('\n');
  const output = [];
  let paragraph = [];
  let listType = null;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    output.push(`<p>${inlineMarkdown(paragraph.join(' '))}</p>`);
    paragraph = [];
  };
  const closeList = () => {
    if (!listType) return;
    output.push(`</${listType}>`);
    listType = null;
  };
  const openList = (type) => {
    if (listType === type) return;
    closeList();
    output.push(`<${type}>`);
    listType = type;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushParagraph();
      closeList();
      continue;
    }
    const heading = line.match(/^(#{2,4})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      closeList();
      const level = Math.min(4, heading[1].length);
      output.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`);
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      flushParagraph();
      openList('ul');
      output.push(`<li>${inlineMarkdown(line.replace(/^[-*]\s+/, ''))}</li>`);
      continue;
    }
    if (/^\d+[.)]\s+/.test(line)) {
      flushParagraph();
      openList('ol');
      output.push(`<li>${inlineMarkdown(line.replace(/^\d+[.)]\s+/, ''))}</li>`);
      continue;
    }
    if (line.startsWith('> ')) {
      flushParagraph();
      closeList();
      output.push(`<blockquote>${inlineMarkdown(line.slice(2))}</blockquote>`);
      continue;
    }
    closeList();
    paragraph.push(line);
  }
  flushParagraph();
  closeList();
  return output.join('');
}

export function formatDate(value, includeYear = false) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const options = includeYear
    ? { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }
    : { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' };
  return new Intl.DateTimeFormat('zh-CN', options).format(date);
}

export function relativeTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '刚刚';
  const delta = Date.now() - date.getTime();
  const minutes = Math.floor(delta / 60000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} 天前`;
  return formatDate(value);
}

export function statusLabel(status) {
  return status === 'done' ? '已归档' : '进行中';
}
