'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { cards, cardById } = require('../lib/data');
const { drawCards, secureShuffle } = require('../lib/draw');
const { localPlan } = require('../lib/agent');
const { localReading, localChatReply } = require('../lib/local-reading');

test('draw returns the requested number of unique valid cards', () => {
  const result = drawCards(cards, { count: 10, reversalProbability: 0.25 });
  assert.equal(result.length, 10);
  assert.equal(new Set(result.map((item) => item.cardId)).size, 10);
  for (const item of result) {
    assert.ok(cardById.has(item.cardId));
    assert.equal(typeof item.reversed, 'boolean');
  }
});

test('draw excludes explicitly excluded cards', () => {
  const excluded = cards.slice(0, 20).map((card) => card.id);
  const result = drawCards(cards, { count: 8, excludeIds: excluded, reversalProbability: 0 });
  assert.equal(result.length, 8);
  assert.ok(result.every((item) => !excluded.includes(item.cardId)));
});

test('reversal probability is applied to every drawn card', () => {
  const alwaysUpright = drawCards(cards, {
    count: 12,
    reversalProbability: 0,
    randomInt: () => 0
  });
  const alwaysReversed = drawCards(cards, {
    count: 12,
    reversalProbability: 1,
    randomInt: () => 0
  });
  assert.ok(alwaysUpright.every((item) => item.reversed === false));
  assert.ok(alwaysReversed.every((item) => item.reversed === true));
});

test('draw rejects invalid counts and insufficient pools', () => {
  assert.throws(() => drawCards(cards, { count: 0 }), /正整数/);
  assert.throws(() => drawCards(cards, { count: 2.5 }), /正整数/);
  assert.throws(() => drawCards(cards, { count: 79 }), /可用牌不足/);
  const most = cards.slice(0, 75).map((card) => card.id);
  assert.throws(() => drawCards(cards, { count: 4, excludeIds: most }), /可用牌不足/);
});

test('secureShuffle does not mutate its input', () => {
  const source = [1, 2, 3, 4];
  const result = secureShuffle(source, () => 0);
  assert.deepEqual(source, [1, 2, 3, 4]);
  assert.notEqual(result, source);
  assert.deepEqual([...result].sort((a, b) => a - b), [1, 2, 3, 4]);
});

test('agent selects sensible built-in spreads from question keywords', () => {
  assert.equal(localPlan('我们最近感情沟通出了问题').spreadId, 'relationship');
  assert.equal(localPlan('这个工作项目要不要跳槽').spreadId, 'career');
  assert.equal(localPlan('我在两个选择之间很纠结').spreadId, 'crossroads');
  assert.equal(localPlan('').spreadId, 'timeline');
  assert.equal(localPlan('过去一直反复发生的家庭议题，我想做一次长期全景梳理').spreadId, 'celtic-cross');
});

test('local fallback reading uses the actual placed card and position', () => {
  const spread = require('../lib/data').spreadById.get('timeline');
  const card = cardById.get('major-00');
  const context = {
    alias: '测试客户',
    question: '接下来三个月的发展',
    notes: '客户正在考虑换工作',
    spread: { name: spread.name, description: spread.description, positions: spread.positions },
    slots: [{ cardId: card.id, reversed: true, position: 1 }],
    messages: []
  };
  const reading = localReading(context, cardById);
  assert.match(reading, /愚者/);
  assert.match(reading, /逆位/);
  assert.match(reading, /现在/);
  const reply = localChatReply(context, cardById, '客户最担心的是收入');
  assert.match(reply, /收入/);
  assert.match(reply, /愚者/);
});
