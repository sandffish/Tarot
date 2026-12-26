'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { cards, spreads, validateData } = require('../lib/data');

test('bundled card and spread data passes integrity validation', () => {
  assert.deepEqual(validateData(), []);
});

test('contains exactly 78 unique tarot cards with complete meanings', () => {
  assert.equal(cards.length, 78);
  assert.equal(new Set(cards.map((card) => card.id)).size, cards.length);
  assert.equal(cards.filter((card) => card.arcana === 'major').length, 22);
  for (const suit of ['wands', 'cups', 'swords', 'pentacles']) {
    assert.equal(cards.filter((card) => card.suit === suit).length, 14, suit);
  }
  for (const card of cards) {
    for (const orientation of ['upright', 'reversed']) {
      assert.ok(card.meaning[orientation].length > 20, `${card.id} ${orientation} meaning`);
      assert.ok(card.keywords[orientation].length >= 2, `${card.id} ${orientation} keywords`);
    }
    assert.ok(card.guidance.length > 8, `${card.id} guidance`);
  }
});

test('all 78 cards include enriched meanings, correspondences and attribution', () => {
  const sourceUrls = new Set();
  for (const card of cards) {
    const details = card.details;
    assert.ok(details, `${card.id} details`);
    for (const section of ['symbolism', 'upright', 'reversed', 'love', 'career', 'advice']) {
      assert.ok(details[section].length > 40, `${card.id} details.${section}`);
    }
    assert.ok(details.upright.length > card.meaning.upright.length, `${card.id} enriched upright`);
    assert.ok(details.reversed.length > card.meaning.reversed.length, `${card.id} enriched reversed`);
    assert.ok(['是', '否', '不确定'].includes(details.yesNo.verdict), `${card.id} yes/no verdict`);
    assert.ok(details.yesNo.text.length > 10, `${card.id} yes/no explanation`);
    assert.ok(Object.keys(details.correspondences).length >= 2, `${card.id} correspondences`);
    const source = new URL(details.source.url);
    assert.equal(source.protocol, 'https:', `${card.id} source protocol`);
    assert.equal(source.hostname, 'tarot.run', `${card.id} source host`);
    assert.ok(source.pathname.startsWith('/zh/library/cards/'), `${card.id} source path`);
    assert.ok(details.source.updatedAt.length > 4, `${card.id} source updated date`);
    sourceUrls.add(details.source.url);
  }
  assert.equal(sourceUrls.size, cards.length);
  assert.equal(cards.filter((card) => card.details.yesNo.verdict === '是').length, 47);
  assert.equal(cards.filter((card) => card.details.yesNo.verdict === '否').length, 14);
  assert.equal(cards.filter((card) => card.details.yesNo.verdict === '不确定').length, 17);
});

test('contains the seven built-in spreads with sequential and valid positions', () => {
  assert.equal(spreads.length, 7);
  assert.deepEqual(
    spreads.map((spread) => spread.id),
    ['single', 'timeline', 'crossroads', 'relationship', 'career', 'horseshoe', 'celtic-cross']
  );
  for (const spread of spreads) {
    assert.equal(spread.cardCount, spread.positions.length);
    assert.equal(typeof spread.readingApproach, 'string', `${spread.id} readingApproach`);
    spread.positions.forEach((position, index) => {
      assert.equal(position.order, index + 1, `${spread.id} order ${index}`);
      assert.ok(position.label.length > 0);
      assert.ok(position.description.length > 0);
      assert.ok(position.readingGuide.length > 0);
      assert.ok(position.x >= 0 && position.x <= 1000, `${spread.id}/${position.label} x`);
      assert.ok(position.y >= 0 && position.y <= 700, `${spread.id}/${position.label} y`);
      assert.ok([0, 90].includes(position.rotation), `${spread.id}/${position.label} rotation`);
    });
  }
});

test('celtic cross opening cards are separated enough to remain readable', () => {
  const celtic = spreads.find((spread) => spread.id === 'celtic-cross');
  assert.ok(celtic);
  const [current, challenge] = celtic.positions;
  assert.equal(challenge.rotation, 90);
  assert.ok(Math.abs(challenge.x - current.x) >= 130, 'current and challenge card centers overlap');
  const keys = celtic.positions.map((position) => `${position.x}:${position.y}`);
  assert.equal(new Set(keys).size, keys.length, 'celtic cross contains duplicate positions');
  const staffColumn = celtic.positions.slice(6);
  staffColumn.slice(1).forEach((position, index) => {
    assert.ok(
      position.y - staffColumn[index].y >= 170,
      'celtic cross staff column needs room for card labels'
    );
  });
});
