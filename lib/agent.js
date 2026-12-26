'use strict';

const { spreads } = require('./data');

const RULES = [
  {
    ids: ['relationship'],
    words: ['关系', '感情', '恋爱', '伴侣', '对象', '对方', '复合', '婚姻', '暧昧', '分手', '喜欢', '沟通'],
    reason: '问题核心涉及双方互动、情感状态或关系动力，关系之镜能把“我 / 对方 / 关系 / 阻碍 / 建议”分开观察。'
  },
  {
    ids: ['career'],
    words: ['工作', '事业', '职业', '跳槽', '面试', '升职', '项目', '创业', '收入', '老板', '同事', 'offer'],
    reason: '问题集中在职业与现实资源，事业罗盘可以同时整理阻力、资源、机会与行动。'
  },
  {
    ids: ['crossroads'],
    words: ['选择', '要不要', '还是', '二选一', '纠结', '决定', 'A 还是 B', '两条路', '去向'],
    reason: '问题包含两个以上选项，十字路口适合比较路径与结果，而不是直接替客户做决定。'
  },
  {
    ids: ['celtic-cross'],
    words: ['复杂', '长期', '家庭', '为什么', '全景', '反复', '过去一直', '深层', '怎么走到这里'],
    reason: '议题涉及多层因素与较长时间跨度，凯尔特十字能从根基、环境、自我与结果做全景整理。'
  }
];

function localPlan(question = '') {
  const text = String(question).trim();
  if (!text) {
    const spread = spreads.find((item) => item.id === 'timeline');
    return {
      spreadId: spread.id,
      name: spread.name,
      cardCount: spread.cardCount,
      reason: '还没有明确问题，先用时间之流建立过去、现在、未来的基础脉络。',
      source: 'local'
    };
  }
  const scored = RULES.map((rule) => ({
    rule,
    score: rule.words.reduce((total, word) => total + (text.includes(word) ? 1 : 0), 0)
  })).sort((a, b) => b.score - a.score);
  let spreadId = 'timeline';
  let reason = '问题既有当下处境也有发展脉络，时间之流是清晰、不过度的起点。';
  if (scored[0].score > 0) {
    spreadId = scored[0].rule.ids[0];
    reason = scored[0].rule.reason;
  } else if (text.length > 55) {
    spreadId = 'horseshoe';
    reason = '问题信息较丰富，马蹄铁能纳入隐藏因素、他人影响与可能结果。';
  }
  const spread = spreads.find((item) => item.id === spreadId) || spreads[1];
  return {
    spreadId: spread.id,
    name: spread.name,
    cardCount: spread.cardCount,
    reason,
    source: 'local'
  };
}

module.exports = { localPlan };
