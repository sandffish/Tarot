'use strict';

const { suitNames } = require('./data');

function normalizeContext(context = {}, cardById) {
  const sourceSpread = context.spread || {};
  const positions = Array.isArray(sourceSpread.positions) ? sourceSpread.positions : [];
  const slots = Array.isArray(context.slots) ? context.slots : [];
  const filled = slots
    .map((slot) => {
      const card = cardById.get(slot.cardId);
      if (!card) return null;
      const positionIndex = Number.isInteger(slot.position) ? slot.position : 0;
      return {
        ...slot,
        positionIndex,
        position: positions[positionIndex] || positions.find((p) => p.order === positionIndex + 1) || {
          order: positionIndex + 1,
          label: `位置 ${positionIndex + 1}`,
          description: '',
          readingGuide: ''
        },
        card
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.positionIndex - b.positionIndex);

  return {
    alias: String(context.alias || '').trim(),
    question: String(context.question || '').trim(),
    notes: String(context.notes || '').trim(),
    spread: {
      name: sourceSpread.name || '未命名牌阵',
      description: sourceSpread.description || '',
      readingApproach: String(sourceSpread.readingApproach || '').trim(),
      positions
    },
    slots: filled,
    messages: Array.isArray(context.messages) ? context.messages.slice(-24) : []
  };
}

function orientationLabel(reversed) {
  return reversed ? '逆位' : '正位';
}

function cardLine(entry) {
  const { card, position, reversed } = entry;
  return `${position.order}. ${position.label} · ${card.name}（${orientationLabel(reversed)}）`;
}

function buildContextText(context, cardById) {
  const normalized = normalizeContext(context, cardById);
  const lines = [];
  if (normalized.alias) lines.push(`客户别名：${normalized.alias}`);
  if (normalized.question) lines.push(`本次问题：${normalized.question}`);
  if (normalized.notes) lines.push(`占卜师备注：${normalized.notes}`);
  lines.push(`牌阵：${normalized.spread.name}${normalized.spread.description ? `（${normalized.spread.description}）` : ''}`);
  if (normalized.spread.readingApproach) lines.push(`牌阵解读思路：${normalized.spread.readingApproach}`);
  lines.push(`牌位总数：${normalized.spread.positions.length}；已放牌：${normalized.slots.length}`);

  if (normalized.slots.length) {
    lines.push('\n已放置的牌：');
    for (const entry of normalized.slots) {
      const { card, position, reversed } = entry;
      lines.push(`\n【${cardLine(entry)}】`);
      lines.push(`位置含义：${position.description || '未注明'}`);
      lines.push(`观察提示：${position.readingGuide || '未注明'}`);
      lines.push(`关键词：${(card.keywords[reversed ? 'reversed' : 'upright'] || []).join('、')}`);
      lines.push(`牌义：${card.meaning[reversed ? 'reversed' : 'upright']}`);
      lines.push(`行动提示：${card.guidance}`);
      if (card.arcana === 'minor') lines.push(`花色：${suitNames[card.suit] || card.suit}；元素：${card.element}`);
      else lines.push(`大阿卡纳；元素：${card.element}`);
    }
  }

  const filledIndexes = new Set(normalized.slots.map((entry) => entry.positionIndex));
  const missing = normalized.spread.positions.filter((_, index) => !filledIndexes.has(index));
  if (missing.length) {
    lines.push('\n尚未放置的牌位：');
    for (const position of missing) {
      lines.push(`${position.order}. ${position.label} — ${position.description}`);
    }
  }

  if (normalized.messages.length) {
    lines.push('\n最近对话：');
    for (const message of normalized.messages) {
      const who = message.role === 'assistant' ? 'AI' : '占卜师';
      lines.push(`${who}：${String(message.content || '').slice(0, 1200)}`);
    }
  }
  return { normalized, text: lines.join('\n') };
}

function localReading(context, cardById) {
  const { normalized } = buildContextText(context, cardById);
  if (!normalized.slots.length) {
    return '## 等待牌面\n\n当前牌阵还没有牌。请先放入至少一张牌，或点击“随机填充 / Agent 自主抽牌”，我会根据牌位、牌义与方向生成结构化解读。';
  }

  const suitCounts = {};
  let majors = 0;
  let reversedCount = 0;
  for (const entry of normalized.slots) {
    if (entry.reversed) reversedCount += 1;
    if (entry.card.arcana === 'major') majors += 1;
    if (entry.card.suit) suitCounts[entry.card.suit] = (suitCounts[entry.card.suit] || 0) + 1;
  }
  const suitSummary = Object.entries(suitCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([suit, count]) => `${suitNames[suit]} ${count} 张`)
    .join('、');

  const themeLine = normalized.question
    ? `这次解读围绕“${normalized.question}”展开。`
    : '这次解读尚未填写明确问题，因此会以牌阵整体能量和位置关系为主。';

  const lines = [];
  lines.push('## 整体观察');
  lines.push('');
  lines.push(themeLine);
  lines.push(`本次使用 **${normalized.spread.name}**，共放置 ${normalized.slots.length} 张牌，其中大阿卡纳 ${majors} 张，逆位 ${reversedCount} 张${suitSummary ? `，花色分布为 ${suitSummary}` : ''}。`);
  if (normalized.spread.readingApproach) {
    lines.push('');
    lines.push(`**牌阵解读思路**：${normalized.spread.readingApproach}`);
  }
  lines.push('');
  lines.push('> 这是基于牌位、关键词与花色结构的本地观察，不是绝对预测。');
  lines.push('');
  lines.push('## 逐位置解读');
  for (const entry of normalized.slots) {
    const { card, position, reversed } = entry;
    const orientation = orientationLabel(reversed);
    lines.push('');
    lines.push(`### ${position.order}. ${position.label} · ${card.name}（${orientation}）`);
    lines.push('');
    lines.push(`**关键词**：${(card.keywords[reversed ? 'reversed' : 'upright'] || []).join(' · ')}`);
    lines.push('');
    lines.push(`**牌义**：${card.meaning[reversed ? 'reversed' : 'upright']}`);
    lines.push('');
    lines.push(`**放在这个位置**：${position.description || '观察这张牌如何回应当前问题。'}`);
    if (position.readingGuide) lines.push(`**读牌时注意**：${position.readingGuide}`);
    lines.push(`**可尝试的行动**：${card.guidance}`);
  }

  lines.push('');
  lines.push('## 牌面之间的关系');
  const suitEntries = Object.entries(suitCounts).sort((a, b) => b[1] - a[1]);
  if (suitEntries.length === 1 && normalized.slots.length >= 3) {
    lines.push(`- 所有牌都集中在${suitNames[suitEntries[0][0]]}，说明本次议题高度聚焦在${suitNames[suitEntries[0][0]]}的主题上，也要留意是否忽略了其他生活面向。`);
  } else if (suitEntries.length > 1) {
    lines.push(`- ${suitEntries.map(([suit, count]) => `${suitNames[suit]} ${count} 张`).join('、')}同时出现，建议比较这些面向之间的拉扯与互补。`);
  }
  if (majors >= Math.ceil(normalized.slots.length / 2)) {
    lines.push('- 大阿卡纳占比较高，说明这件事可能牵动较长期的生命课题，而不是单一事件。');
  }
  if (reversedCount > normalized.slots.length / 2) {
    lines.push('- 逆位较多，可先把它理解为能量受阻、向内转化或延迟显现，不必直接等同于负面结果。');
  } else if (reversedCount === 0 && normalized.slots.length >= 3) {
    lines.push('- 全部为正位，能量表达相对直接；仍要留意是否忽略了潜在阻力。');
  }
  const first = normalized.slots[0];
  const last = normalized.slots[normalized.slots.length - 1];
  if (first && last && normalized.slots.length > 1) {
    lines.push(`- 从“${first.position.label}”的${first.card.name}走向“${last.position.label}”的${last.card.name}，可以观察议题如何从一种能量过渡到另一种能量。`);
  }

  lines.push('');
  lines.push('## 行动建议');
  for (const entry of normalized.slots.slice(-3)) {
    lines.push(`- **${entry.position.label}**：${entry.card.guidance}`);
  }
  if (normalized.notes) lines.push(`- 结合你的备注“${normalized.notes.slice(0, 80)}”，可在解读时进一步确认客户的真实关注点。`);
  lines.push('');
  lines.push('## 收束');
  lines.push('牌面提供的是观察角度，不是必须发生的结果。把最引起共鸣的一张牌带回客户的问题，询问它如何对应现实处境，通常会比急着给出结论更有帮助。');
  return lines.join('\n');
}

function localChatReply(context, cardById, message) {
  const { normalized } = buildContextText(context, cardById);
  const text = String(message || '').trim();
  if (!normalized.slots.length) {
    return `我收到了你的补充：“${text.slice(0, 140)}”。当前牌阵还没有牌，放入牌后我才能把这段背景与具体位置、牌义连起来。`;
  }
  const focus = normalized.slots.find((entry) => entry.reversed) || normalized.slots[0];
  const next = normalized.slots[normalized.slots.length - 1];
  const lines = [
    `我把“${text.slice(0, 160)}”放回当前牌阵来看。`,
    '',
    `最值得先核对的是 **${focus.position.label} · ${focus.card.name}（${orientationLabel(focus.reversed)}）**。它的关键词是“${focus.card.keywords[focus.reversed ? 'reversed' : 'upright'].join('、')}”，而位置提示提醒你：${focus.position.readingGuide || focus.position.description}`,
    '',
    `结合 **${next.position.label} · ${next.card.name}（${orientationLabel(next.reversed)}）**，可以把这段背景理解为局面正在从“${focus.card.keywords[focus.reversed ? 'reversed' : 'upright'][0]}”走向“${next.card.keywords[next.reversed ? 'reversed' : 'upright'][0]}”。`,
    '',
    `一个可以带回对话的问题：这段补充里，哪一部分是已经发生的事实，哪一部分是你对结果的担心？先分清这两层，再决定下一步。`
  ];
  if (normalized.notes) lines.push('', `另：你的备注“${normalized.notes.slice(0, 90)}”也会被纳入后续解读。`);
  return lines.join('\n');
}

module.exports = { normalizeContext, buildContextText, localReading, localChatReply, orientationLabel };
