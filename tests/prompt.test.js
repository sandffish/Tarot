'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { cardById, spreadById } = require('../lib/data');
const { buildMessages } = require('../lib/prompt');
const { localReading } = require('../lib/local-reading');

function buildContext() {
  const spread = spreadById.get('timeline');
  const card = cardById.get('major-00');
  return {
    alias: '测试客户',
    question: '接下来三个月的工作发展',
    notes: '客户正在考虑转换方向',
    spread: {
      name: spread.name,
      description: spread.description,
      readingApproach: '先核对过去留下的惯性，再看现在与未来的转折；最后提出一个可执行动作。',
      positions: spread.positions
    },
    slots: [{ cardId: card.id, reversed: false, position: 1 }],
    messages: [{ role: 'user', content: '客户补充：目前还没有正式提出离职。' }]
  };
}

test('full reading prompt includes the spread reading approach', () => {
  const context = buildContext();
  const { messages } = buildMessages(context, 'reading', '', cardById);
  const prompt = messages.map((message) => message.content).join('\n');
  assert.match(prompt, /牌阵解读思路/);
  assert.match(prompt, /先核对过去留下的惯性/);
});

test('chat prompt includes the spread reading approach', () => {
  const context = buildContext();
  const { messages } = buildMessages(context, 'chat', '客户最担心收入', cardById);
  const prompt = messages.map((message) => message.content).join('\n');
  assert.match(prompt, /牌阵解读思路/);
  assert.match(prompt, /最后提出一个可执行动作/);
});

test('local reading displays the spread reading approach', () => {
  const reading = localReading(buildContext(), cardById);
  assert.match(reading, /牌阵解读思路/);
  assert.match(reading, /先核对过去留下的惯性/);
});
