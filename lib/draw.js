'use strict';

const crypto = require('node:crypto');

function secureShuffle(items, randomInt = crypto.randomInt) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1);
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

function drawCards(cards, options = {}) {
  const {
    count = 1,
    excludeIds = [],
    reversalProbability = 0.25,
    randomInt = crypto.randomInt
  } = options;
  const exclude = new Set(excludeIds);
  const pool = cards.filter((card) => !exclude.has(card.id));
  const requested = Number(count);
  if (!Number.isInteger(requested) || requested < 1) {
    throw new Error('抽牌数量必须是正整数');
  }
  if (requested > pool.length) {
    throw new Error(`可用牌不足：请求 ${requested} 张，仅剩 ${pool.length} 张`);
  }
  const probability = Math.max(0, Math.min(1, Number(reversalProbability) || 0));
  return secureShuffle(pool, randomInt).slice(0, requested).map((card) => ({
    cardId: card.id,
    reversed: randomInt(10000) < Math.round(probability * 10000)
  }));
}

module.exports = { secureShuffle, drawCards };
