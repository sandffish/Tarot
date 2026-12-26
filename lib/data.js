'use strict';

const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const dataDir = path.join(rootDir, 'data');

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(dataDir, file), 'utf8'));
}

const cards = readJson('cards.json');
const spreads = readJson('spreads.json');
const cardById = new Map(cards.map((card) => [card.id, card]));
const spreadById = new Map(spreads.map((spread) => [spread.id, spread]));

const suitNames = {
  wands: '权杖',
  cups: '圣杯',
  swords: '宝剑',
  pentacles: '星币'
};

function validateData(cardList = cards, spreadList = spreads) {
  const errors = [];
  const ids = new Set();
  for (const card of cardList) {
    if (!card.id || ids.has(card.id)) errors.push(`Invalid or duplicate card id: ${card.id}`);
    ids.add(card.id);
    if (!card.name || !card.en || !card.glyph) errors.push(`Missing card labels: ${card.id}`);
    for (const orientation of ['upright', 'reversed']) {
      if (!Array.isArray(card.keywords?.[orientation]) || card.keywords[orientation].length < 2) {
        errors.push(`Missing ${orientation} keywords: ${card.id}`);
      }
      if (!card.meaning?.[orientation]) errors.push(`Missing ${orientation} meaning: ${card.id}`);
    }
    if (!card.guidance) errors.push(`Missing guidance: ${card.id}`);
    const details = card.details;
    if (!details) {
      errors.push(`Missing extended card details: ${card.id}`);
      continue;
    }
    for (const section of ['symbolism', 'upright', 'reversed', 'love', 'career', 'advice']) {
      if (typeof details[section] !== 'string' || details[section].trim().length < 20) {
        errors.push(`Incomplete details.${section}: ${card.id}`);
      }
    }
    if (!['是', '否', '不确定'].includes(details.yesNo?.verdict)) {
      errors.push(`Invalid yes/no verdict: ${card.id}`);
    }
    if (!details.yesNo?.text || typeof details.yesNo.text !== 'string') {
      errors.push(`Missing yes/no explanation: ${card.id}`);
    }
    if (!details.correspondences || !Object.keys(details.correspondences).length) {
      errors.push(`Missing correspondences: ${card.id}`);
    }
    let sourceUrl;
    try {
      sourceUrl = new URL(details.source?.url || '');
    } catch {
      errors.push(`Invalid details source URL: ${card.id}`);
      continue;
    }
    if (sourceUrl.protocol !== 'https:' || sourceUrl.hostname !== 'tarot.run' || !sourceUrl.pathname.startsWith('/zh/library/cards/')) {
      errors.push(`Unexpected details source URL: ${card.id}`);
    }
    if (!details.source?.name || !details.source?.updatedAt) {
      errors.push(`Incomplete details source metadata: ${card.id}`);
    }
  }
  const majors = cardList.filter((card) => card.arcana === 'major');
  if (majors.length !== 22) errors.push(`Expected 22 major arcana, got ${majors.length}`);
  for (const suit of Object.keys(suitNames)) {
    const count = cardList.filter((card) => card.suit === suit).length;
    if (count !== 14) errors.push(`Expected 14 ${suit} cards, got ${count}`);
  }
  if (cardList.length !== 78) errors.push(`Expected 78 cards, got ${cardList.length}`);

  const spreadIds = new Set();
  for (const spread of spreadList) {
    if (!spread.id || spreadIds.has(spread.id)) errors.push(`Invalid or duplicate spread id: ${spread.id}`);
    spreadIds.add(spread.id);
    if (!spread.name || !spread.description) errors.push(`Missing spread text: ${spread.id}`);
    if (typeof spread.readingApproach !== 'string') errors.push(`Invalid readingApproach: ${spread.id}`);
    if (!Array.isArray(spread.positions) || spread.positions.length === 0) {
      errors.push(`Spread has no positions: ${spread.id}`);
      continue;
    }
    if (spread.cardCount !== spread.positions.length) errors.push(`cardCount mismatch: ${spread.id}`);
    const orders = new Set();
    for (const pos of spread.positions) {
      if (!Number.isInteger(pos.order) || pos.order < 1 || orders.has(pos.order)) {
        errors.push(`Invalid position order: ${spread.id}/${pos.order}`);
      }
      orders.add(pos.order);
      if (!pos.label || !pos.description || !pos.readingGuide) {
        errors.push(`Missing position guidance: ${spread.id}/${pos.label}`);
      }
      if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y) || pos.x < 0 || pos.x > 1000 || pos.y < 0 || pos.y > 700) {
        errors.push(`Position outside stage: ${spread.id}/${pos.label}`);
      }
    }
  }
  return errors;
}

module.exports = {
  rootDir,
  dataDir,
  cards,
  spreads,
  cardById,
  spreadById,
  suitNames,
  validateData
};
