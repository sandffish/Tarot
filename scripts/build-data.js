const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const dataDir = path.join(root, 'data');

const majors = [
  {
    id: 'major-00', name: '愚者', en: 'The Fool', rank: '0', element: '风', glyph: '✦',
    keywords: { upright: ['新开始', '自由', '信任直觉'], reversed: ['鲁莽', '逃避责任', '准备不足'] },
    meaning: {
      upright: '带着好奇心迈出第一步，新的旅程正在展开。此刻重要的不是把路看得一清二楚，而是愿意以开放心态进入未知。',
      reversed: '热情有余而计划不足，也可能因为害怕未知而迟迟不出发。自由若没有边界，容易变成逃避。'
    },
    guidance: '先迈出可承受的一小步，再让路逐渐清晰。'
  },
  {
    id: 'major-01', name: '魔术师', en: 'The Magician', rank: 'I', element: '风', glyph: '∞',
    keywords: { upright: ['显化', '资源', '主动创造'], reversed: ['操控', '才华浪费', '意图不清'] },
    meaning: {
      upright: '你已经拥有推动局面所需的工具与能力。把想法转成明确意图，并通过行动让资源开始流动。',
      reversed: '能力没有聚焦，或沟通中夹带操控与不诚实。也可能是在等待一个并不需要等待的时机。'
    },
    guidance: '列出手中已有的资源，选择一个今天就能执行的动作。'
  },
  {
    id: 'major-02', name: '女祭司', en: 'The High Priestess', rank: 'II', element: '水', glyph: '☾',
    keywords: { upright: ['直觉', '潜意识', '静观'], reversed: ['忽视直觉', '秘密', '信息不透明'] },
    meaning: {
      upright: '答案暂时藏在表面之下。放慢速度，倾听身体与直觉的反应，比急于求证更有帮助。',
      reversed: '你可能压下了内在的警示，或被不完整的信息带着走。需要区分“暂时不说”和“刻意隐瞒”。'
    },
    guidance: '在做决定前留出一段不被打扰的静默。'
  },
  {
    id: 'major-03', name: '皇后', en: 'The Empress', rank: 'III', element: '土', glyph: '♀',
    keywords: { upright: ['丰盛', '滋养', '创造'], reversed: ['过度付出', '依赖', '创造力受阻'] },
    meaning: {
      upright: '生命力与创造力正在生长。适合照顾关系、身体和作品，让事物在稳定环境里自然成熟。',
      reversed: '照顾他人时忽略了自己，或用付出换取安全感。创造需要通过休息和边界重新获得养分。'
    },
    guidance: '先补充自己的能量，再决定要给予什么。'
  },
  {
    id: 'major-04', name: '皇帝', en: 'The Emperor', rank: 'IV', element: '火', glyph: '♂',
    keywords: { upright: ['秩序', '边界', '权威'], reversed: ['控制', '僵化', '权力失衡'] },
    meaning: {
      upright: '结构、责任与清晰规则能够稳住局面。此刻适合承担领导责任，建立可持续的边界。',
      reversed: '过度控制会让关系或项目失去弹性；也可能是缺少结构，导致决定迟迟无法落地。'
    },
    guidance: '检查规则是在保护目标，还是在维护控制感。'
  },
  {
    id: 'major-05', name: '教皇', en: 'The Hierophant', rank: 'V', element: '土', glyph: '⚭',
    keywords: { upright: ['传统', '指导', '信念体系'], reversed: ['教条', '叛逆', '价值冲突'] },
    meaning: {
      upright: '既有的方法、导师或共同信念能提供方向。适合学习规范，也可以在传统中寻找可靠的支持。',
      reversed: '旧规则与个人价值发生冲突。盲目服从或为了反对而反对，都不能带来真正的自由。'
    },
    guidance: '分辨哪些传统值得继承，哪些限制需要被重新协商。'
  },
  {
    id: 'major-06', name: '恋人', en: 'The Lovers', rank: 'VI', element: '风', glyph: '⚭',
    keywords: { upright: ['选择', '吸引', '价值一致'], reversed: ['摇摆', '失衡', '错误选择'] },
    meaning: {
      upright: '一段关系或重要选择要求你诚实面对价值排序。真正的连接来自一致，而不只是吸引。',
      reversed: '选择被恐惧或外界期待左右，关系中出现回避、不对等或价值冲突。'
    },
    guidance: '把最重要的价值写下来，再问哪个选择更接近它。'
  },
  {
    id: 'major-07', name: '战车', en: 'The Chariot', rank: 'VII', element: '水', glyph: '⚔',
    keywords: { upright: ['意志', '推进', '掌控'], reversed: ['方向失控', '停滞', '内在冲突'] },
    meaning: {
      upright: '明确目标后，意志与纪律能够推动局面快速前进。相反的力量被你整合成同一方向。',
      reversed: '动力仍在，但方向互相拉扯，容易用力过猛或陷入停滞。先处理内在冲突再加速。'
    },
    guidance: '确认目标与边界，再把注意力集中到一个方向。'
  },
  {
    id: 'major-08', name: '力量', en: 'Strength', rank: 'VIII', element: '火', glyph: '♌',
    keywords: { upright: ['温柔的勇气', '自制', '耐心'], reversed: ['自我怀疑', '压抑', '用力过猛'] },
    meaning: {
      upright: '真正的力量不是压住情绪，而是与它共处并有意识地回应。耐心与温柔能驯服最强烈的冲动。',
      reversed: '你可能在否定自己的感受，或因害怕失控而过度用力。自信需要通过一次次温和的实践恢复。'
    },
    guidance: '用更柔软的方式处理眼前最紧绷的部分。'
  },
  {
    id: 'major-09', name: '隐士', en: 'The Hermit', rank: 'IX', element: '土', glyph: '◉',
    keywords: { upright: ['独处', '内省', '寻找答案'], reversed: ['孤立', '逃避', '过度封闭'] },
    meaning: {
      upright: '暂时离开噪音，向内寻找真正的问题与答案。独处不是拒绝世界，而是为了看清自己的灯。',
      reversed: '内省变成了孤立，或你用“想清楚”来拖延与世界的接触。需要重新建立适度连接。'
    },
    guidance: '保留独处时间，但也约定一个重新回到人群的时点。'
  },
  {
    id: 'major-10', name: '命运之轮', en: 'Wheel of Fortune', rank: 'X', element: '火', glyph: '☸',
    keywords: { upright: ['周期', '转变', '时机'], reversed: ['停滞', '抗拒变化', '重复模式'] },
    meaning: {
      upright: '局面进入新的周期，外部条件正在转动。顺势而为比执着于旧位置更有力量。',
      reversed: '你可能在与变化较劲，或反复进入同一种模式。转机需要从改变自己的反应开始。'
    },
    guidance: '辨认这一轮真正要你放手与迎接的变化。'
  },
  {
    id: 'major-11', name: '正义', en: 'Justice', rank: 'XI', element: '风', glyph: '⚖',
    keywords: { upright: ['公平', '因果', '清晰判断'], reversed: ['偏颇', '逃避责任', '失衡'] },
    meaning: {
      upright: '事实、责任与后果需要被放在同一张桌上衡量。诚实而清晰的判断会带来应得的结果。',
      reversed: '判断受到偏见或情绪影响，也可能有人不愿承担自己的部分。先回到事实与边界。'
    },
    guidance: '列出事实、责任与代价，不急着替任何一方辩护。'
  },
  {
    id: 'major-12', name: '倒吊人', en: 'The Hanged Man', rank: 'XII', element: '水', glyph: '♆',
    keywords: { upright: ['暂停', '视角转换', '放下'], reversed: ['拖延', '无谓牺牲', '拒绝改变'] },
    meaning: {
      upright: '暂停并非停滞，而是让旧视角失去支点。愿意换个方向看，才能发现此前忽略的意义。',
      reversed: '牺牲已经失去意义，或你用等待来拖延决定。需要区分有意识的暂停和被动拖延。'
    },
    guidance: '问自己：如果放下这个执念，我会看见什么？'
  },
  {
    id: 'major-13', name: '死神', en: 'Death', rank: 'XIII', element: '水', glyph: '☠',
    keywords: { upright: ['结束', '转化', '放手'], reversed: ['抗拒结束', '拖延转变', '旧模式纠缠'] },
    meaning: {
      upright: '某个阶段确实结束了。承认结束，才能为新的生命腾出空间；这是转化，不是单纯的失去。',
      reversed: '明知需要结束却仍紧抓不放，旧模式因此被拖得更久。真正的恐惧往往来自对未知的想象。'
    },
    guidance: '为必须结束的部分举行一个明确的告别。'
  },
  {
    id: 'major-14', name: '节制', en: 'Temperance', rank: 'XIV', element: '火', glyph: '⚗',
    keywords: { upright: ['平衡', '调和', '渐进'], reversed: ['失衡', '极端', '缺乏耐心'] },
    meaning: {
      upright: '不同力量正在被调和成新的比例。缓慢而持续的调整，比剧烈摆动更接近可持续的答案。',
      reversed: '生活出现过度或失衡，耐心被焦虑取代。需要重新校准节奏，而不是用更大力气硬撑。'
    },
    guidance: '把目标拆成可调节的小比例，观察身体的反馈。'
  },
  {
    id: 'major-15', name: '恶魔', en: 'The Devil', rank: 'XV', element: '土', glyph: '⛧',
    keywords: { upright: ['欲望', '束缚', '阴影'], reversed: ['解脱', '看见执念', '重获选择'] },
    meaning: {
      upright: '某个欲望、习惯或关系正在形成束缚。锁链未必完全由外界加上，也需要诚实看见自己的参与。',
      reversed: '你开始看清束缚的机制，并有能力松开它。真正的解放来自承认阴影，而不是否认欲望。'
    },
    guidance: '写下你害怕失去的东西，辨认它如何影响选择。'
  },
  {
    id: 'major-16', name: '塔', en: 'The Tower', rank: 'XVI', element: '火', glyph: '☄',
    keywords: { upright: ['突变', '真相', '结构崩塌'], reversed: ['延迟爆发', '内部动荡', '勉强维持'] },
    meaning: {
      upright: '不稳固的结构正在被真相击穿。冲击令人不安，却也结束了长期的自我欺骗。',
      reversed: '外部看似维持，内部已经出现裂缝。拖延崩塌可能让代价变大，早些面对更有利。'
    },
    guidance: '先保护最重要的部分，再决定哪些结构必须重建。'
  },
  {
    id: 'major-17', name: '星星', en: 'The Star', rank: 'XVII', element: '风', glyph: '★',
    keywords: { upright: ['希望', '疗愈', '长期愿景'], reversed: ['失望', '信心低落', '重新校准'] },
    meaning: {
      upright: '经历过动荡后，希望重新出现。此刻适合疗愈、许愿与朝着长期愿景恢复信任。',
      reversed: '信心暂时低落，理想与现实之间出现距离。不要急着否定希望，先修复支撑它的日常。'
    },
    guidance: '做一个很小但能恢复信心的动作。'
  },
  {
    id: 'major-18', name: '月亮', en: 'The Moon', rank: 'XVIII', element: '水', glyph: '☽',
    keywords: { upright: ['未知', '情绪迷雾', '潜意识'], reversed: ['迷雾散去', '焦虑减退', '看清潜台词'] },
    meaning: {
      upright: '信息并不完整，情绪与想象容易放大恐惧。先不要下结论，允许直觉提供线索但保留空间。',
      reversed: '迷雾开始散去，你能区分真实风险与想象。仍需温柔处理残留的不安与旧记忆。'
    },
    guidance: '把担心写下来，分别标注事实、猜测与身体感受。'
  },
  {
    id: 'major-19', name: '太阳', en: 'The Sun', rank: 'XIX', element: '火', glyph: '☀',
    keywords: { upright: ['清晰', '活力', '成功'], reversed: ['迟来的喜悦', '过度乐观', '能量不足'] },
    meaning: {
      upright: '局面变得清晰，生命力与自信回归。适合展示自己、庆祝成果并享受当下的光。',
      reversed: '好消息可能延迟，或你暂时无法感到应有的快乐。也可能需要防止过度乐观而忽略细节。'
    },
    guidance: '允许自己看见已经做到的部分，再继续向前。'
  },
  {
    id: 'major-20', name: '审判', en: 'Judgement', rank: 'XX', element: '火', glyph: '✦',
    keywords: { upright: ['觉醒', '召唤', '复盘'], reversed: ['回避决定', '自我怀疑', '旧事未了'] },
    meaning: {
      upright: '一次重要的内在召唤正在出现。回顾过去并非为了自责，而是为了回应真正想成为的自己。',
      reversed: '对决定的恐惧让你停在原地，或旧事尚未真正被整合。需要先听到自己的声音，而非审判自己。'
    },
    guidance: '用旁观者的视角复盘，再问自己愿意回应什么召唤。'
  },
  {
    id: 'major-21', name: '世界', en: 'The World', rank: 'XXI', element: '土', glyph: '♁',
    keywords: { upright: ['完成', '整合', '新阶段'], reversed: ['未收尾', '差一步', '拓展受限'] },
    meaning: {
      upright: '一个周期完成，经验被整合成新的整体。可以庆祝成果，也有空间进入更大的世界。',
      reversed: '收尾还差一步，或旧阶段没有真正结束，新的开始因此被拖住。先补上关键缺口。'
    },
    guidance: '确认最后一件必须完成的事，然后允许自己进入下一章。'
  }
].map((card) => ({ ...card, arcana: 'major', suit: null, court: null }));

const suits = [
  { id: 'wands', zh: '权杖', en: 'Wands', element: '火', glyph: '♠', keywordUp: '热情', keywordRev: '消耗', prefix: '在行动、事业与创造力的领域，', revPrefix: '当行动的火候失控或热情被消耗时，', guidance: '把热情落到一个可执行的动作上。' },
  { id: 'cups', zh: '圣杯', en: 'Cups', element: '水', glyph: '♡', keywordUp: '共情', keywordRev: '情绪内耗', prefix: '在情感、关系与内在感受的领域，', revPrefix: '当情绪流动受阻或关系边界模糊时，', guidance: '先命名感受，再决定如何回应。' },
  { id: 'swords', zh: '宝剑', en: 'Swords', element: '风', glyph: '†', keywordUp: '清晰', keywordRev: '思绪过载', prefix: '在思考、沟通与决策的领域，', revPrefix: '当思绪过载或沟通出现偏差时，', guidance: '把事实、解释和情绪分开来看。' },
  { id: 'pentacles', zh: '星币', en: 'Pentacles', element: '土', glyph: '◆', keywordUp: '务实', keywordRev: '资源卡顿', prefix: '在资源、工作与日常生活的领域，', revPrefix: '当资源分配或现实节奏失衡时，', guidance: '回到可衡量的一步，先处理眼前现实。' }
];

const ranks = [
  { key: 'ace', numeral: 'A', zh: '王牌', en: 'Ace', up: ['开端', '潜力', '纯粹'], rev: ['延迟', '未落地', '错失'], upright: '一颗新的种子已经出现，先接住最初的冲动与机会', reversed: '机会还停留在想象中，能量被分散或方向未明', guidance: '先确认你真正想启动的是什么。' },
  { key: 'two', numeral: '2', zh: '二', en: 'Two', up: ['平衡', '合作', '选择'], rev: ['失衡', '摇摆', '分歧'], upright: '需要在两端之间建立平衡，合作与选择同时出现', reversed: '关系或计划失去配重，犹豫让进度停住', guidance: '把两个选项的代价与收益写清楚。' },
  { key: 'three', numeral: '3', zh: '三', en: 'Three', up: ['扩展', '协作', '初步成果'], rev: ['配合不畅', '延迟', '分散'], upright: '早期成果开始成形，协作和外部的回应带来扩展', reversed: '团队配合不顺，成果被拖延或期待过高', guidance: '先完成一个能被看见的小里程碑。' },
  { key: 'four', numeral: '4', zh: '四', en: 'Four', up: ['稳定', '边界', '巩固'], rev: ['僵化', '不安', '停滞'], upright: '结构逐渐稳定，适合巩固边界、休息和保存成果', reversed: '过度防守或停滞，安全感变成了束缚', guidance: '检查你是在保护价值，还是只是在害怕变化。' },
  { key: 'five', numeral: '5', zh: '五', en: 'Five', up: ['冲突', '失衡', '挑战'], rev: ['缓和', '压抑', '未解决'], upright: '摩擦与失衡暴露了真正需要调整的地方', reversed: '冲突开始缓和，或矛盾被压到表面之下', guidance: '把争执翻译成未被满足的需要。' },
  { key: 'six', numeral: '6', zh: '六', en: 'Six', up: ['回馈', '修复', '流动'], rev: ['不对等', '旧事', '拖欠'], upright: '关系或资源出现回馈与调整，旧账被重新平衡', reversed: '付出与回报不对等，旧问题再次浮现', guidance: '确认你给出的，是否也是对方真正需要的。' },
  { key: 'seven', numeral: '7', zh: '七', en: 'Seven', up: ['评估', '耐心', '策略'], rev: ['分心', '焦虑', '幻想'], upright: '进展进入评估期，需要耐心、策略与内在辨别', reversed: '被诱惑分散注意力，或因为焦虑而反复检查', guidance: '先分辨哪些是事实，哪些是担忧投射。' },
  { key: 'eight', numeral: '8', zh: '八', en: 'Eight', up: ['推进', '熟练', '加速'], rev: ['失控', '仓促', '返工'], upright: '能量加快，熟练度与推进力足以带来明显移动', reversed: '用力过猛或节奏失控，容易出现返工', guidance: '保持节奏，把速度用在最重要的环节。' },
  { key: 'nine', numeral: '9', zh: '九', en: 'Nine', up: ['接近完成', '独立', '积累'], rev: ['疲倦', '过度承担', '收尾困难'], upright: '接近一个阶段的尾声，独立承担与积累带来成果', reversed: '疲惫与过度承担让最后一步变得艰难', guidance: '允许别人分担，也允许自己暂时停下。' },
  { key: 'ten', numeral: '10', zh: '十', en: 'Ten', up: ['完成', '责任', '循环'], rev: ['负担', '拖延', '循环未闭'], upright: '一个循环走到顶点，责任、完成与下一轮交接同时出现', reversed: '负担过重或不愿结束，旧循环被拖长', guidance: '列出可以放下、交付或结束的事项。' },
  { key: 'page', numeral: 'P', zh: '侍从', en: 'Page', court: 'page', up: ['消息', '学习', '好奇'], rev: ['信息不足', '稚嫩', '分心'], upright: '一则消息、一个学习机会或好奇的起点正在出现', reversed: '信息不完整，或只有热情还缺少练习', guidance: '先问一个更具体的问题，再采取行动。' },
  { key: 'knight', numeral: 'N', zh: '骑士', en: 'Knight', court: 'knight', up: ['行动', '追求', '冲刺'], rev: ['冲动', '反复', '鲁莽'], upright: '行动力被点燃，适合追击目标与快速试探', reversed: '冲动、反复或只顾速度而忽略后果', guidance: '在出发前确认方向，而不是出发后再找路径。' },
  { key: 'queen', numeral: 'Q', zh: '王后', en: 'Queen', court: 'queen', up: ['成熟', '滋养', '洞察'], rev: ['耗竭', '依赖', '自我怀疑'], upright: '内在的成熟与滋养开始显现，能以稳定方式影响局面', reversed: '过度照料、情绪耗尽或安全感不足', guidance: '先照顾自己的感受，再回应外界。' },
  { key: 'king', numeral: 'K', zh: '国王', en: 'King', court: 'king', up: ['掌控', '领导', '责任'], rev: ['控制', '固执', '权力失衡'], upright: '外在掌控与领导力成熟，适合做决定和承担责任', reversed: '控制欲、固执或权威使用不当', guidance: '把控制换成清晰的标准和边界。' }
];

const minors = [];
for (const suit of suits) {
  for (const rank of ranks) {
    const id = `minor-${suit.id}-${rank.key}`;
    const court = rank.court || null;
    minors.push({
      id,
      name: `${suit.zh}${rank.zh}`,
      en: `${rank.en} of ${suit.en}`,
      arcana: 'minor',
      suit: suit.id,
      rank: rank.numeral,
      element: suit.element,
      glyph: suit.glyph,
      court,
      keywords: {
        upright: [rank.up[0], rank.up[1], suit.keywordUp],
        reversed: [rank.rev[0], rank.rev[1], suit.keywordRev]
      },
      meaning: {
        upright: `${suit.prefix}${rank.upright}。这张牌把${suit.zh}的主题具体化为可观察的行动与选择。`,
        reversed: `${suit.revPrefix}${rank.reversed}。它提示你先处理内在阻力，再决定外部动作。`
      },
      guidance: `${rank.guidance}${suit.guidance}`
    });
  }
}

const cards = [...majors, ...minors];
fs.writeFileSync(path.join(dataDir, 'cards.json'), JSON.stringify(cards, null, 2), 'utf8');

const p = (order, label, description, readingGuide, x, y, rotation = 0) => ({ order, label, description, readingGuide, x, y, rotation });
const base = {
  stage: { width: 1000, height: 700 },
  custom: false,
  connections: []
};
const spreads = [
  {
    ...base,
    id: 'single', name: '单牌指引', en: 'Single Card Guidance', category: '日常', difficulty: '入门', cardCount: 1,
    description: '用一张牌抓住此刻最核心的讯息，适合一事一问或快速确认能量。',
    useCases: ['今日能量', '一事一问', '快速确认'],
    positions: [
      p(1, '当下讯息', '此刻最需要被看见的核心能量。', '先描述这张牌给你的第一印象，再回到问题：它提醒你注意什么？', 500, 360)
    ]
  },
  {
    ...base,
    id: 'timeline', name: '时间之流', en: 'Past · Present · Future', category: '日常', difficulty: '入门', cardCount: 3,
    description: '查看一个问题的来路、当下与可能走向，帮助整理事情的发展脉络。',
    useCases: ['日常反思', '关系变化', '项目进展'],
    positions: [
      p(1, '过去', '塑造当前处境的背景、惯性或已经发生的影响。', '区分事实与记忆：这里有什么仍在影响现在？', 230, 360),
      p(2, '现在', '当下最真实的能量与主要矛盾。', '观察这张牌如何承接过去，又如何指向下一步。', 500, 360),
      p(3, '未来', '若当前趋势延续，可能展开的方向。', '把它当作趋势而非保证，找出你能改变的部分。', 770, 360)
    ],
    connections: [[0, 1], [1, 2]]
  },
  {
    ...base,
    id: 'crossroads', name: '十字路口', en: 'The Crossroads', category: '决策', difficulty: '进阶', cardCount: 5,
    description: '把一个决定拆成两条路径，分别观察行动方向与其可能结果。',
    useCases: ['二选一', '职业选择', '关系决定'],
    positions: [
      p(1, '现状', '决策发生时的真实处境与核心张力。', '先看什么让选择变得困难，再避免把想象当成事实。', 500, 360),
      p(2, '选项 A', '选择 A 的行动姿态与关键条件。', '这条路径需要你付出什么？它真正吸引你的是什么？', 235, 190),
      p(3, 'A 的结果', '若沿 A 推进，当前趋势可能带来的结果。', '结果是否可承受？它与你的长期价值一致吗？', 235, 540),
      p(4, '选项 B', '选择 B 的行动姿态与关键条件。', '这条路径在回避什么，又会打开什么？', 765, 190),
      p(5, 'B 的结果', '若沿 B 推进，当前趋势可能带来的结果。', '把两条结果放在一起比较，而不是只看眼前安慰。', 765, 540)
    ],
    connections: [[0, 1], [1, 2], [0, 3], [3, 4]]
  },
  {
    ...base,
    id: 'relationship', name: '关系之镜', en: 'Relationship Mirror', category: '关系', difficulty: '进阶', cardCount: 5,
    description: '观察双方各自的状态、关系动力、阻力与可调整的方向。',
    useCases: ['亲密关系', '合作关系', '沟通困境'],
    positions: [
      p(1, '我', '问卜者在这段关系中的状态、需求与投射。', '把感受和事实分开：我真正需要的是什么？', 245, 205),
      p(2, '对方', '对方当前的能量与可能的立场。', '不要替他做心理判断，只观察牌面呈现的姿态。', 755, 205),
      p(3, '关系现状', '双方互动形成的关系场与核心动力。', '这段关系的真实节奏是什么？谁在推动，谁在退让？', 500, 360),
      p(4, '阻碍', '让关系停滞或失衡的关键因素。', '阻碍未必是对方，也可能是共同的恐惧或结构问题。', 315, 565),
      p(5, '建议', '下一步更适合采取的态度与行动。', '建议应具体到可执行的行为，而不是一句空泛的“多沟通”。', 685, 565)
    ],
    connections: [[0, 2], [1, 2], [2, 3], [2, 4]]
  },
  {
    ...base,
    id: 'career', name: '事业罗盘', en: 'Career Compass', category: '事业', difficulty: '进阶', cardCount: 5,
    description: '从现状、阻力、资源、机会与行动五个方向梳理职业课题。',
    useCases: ['职业方向', '跳槽评估', '项目推进'],
    positions: [
      p(1, '现状', '当前工作处境与真实能量。', '区分外部条件与自己长期积累的疲惫。', 500, 360),
      p(2, '阻碍', '限制推进的关键阻力。', '它是能力问题、资源问题，还是方向不一致？', 240, 205),
      p(3, '资源', '已经拥有但可能被忽略的支持。', '找出可以立即调用的人、技能或条件。', 240, 545),
      p(4, '机会', '值得留意的新窗口或外部变化。', '机会是否与你的长期目标一致？代价是什么？', 760, 205),
      p(5, '行动', '当下最值得执行的一步。', '把建议压缩成一个本周能完成的动作。', 760, 545)
    ],
    connections: [[0, 1], [0, 2], [0, 3], [0, 4]]
  },
  {
    ...base,
    id: 'horseshoe', name: '马蹄铁', en: 'Horseshoe Spread', category: '综合', difficulty: '进阶', cardCount: 7,
    description: '沿一条弧形时间线观察问题的来路、隐藏因素、阻力、影响、建议与结果。',
    useCases: ['综合问题', '阶段复盘', '复杂决策'],
    positions: [
      p(1, '过去', '问题的起源与已经形成的惯性。', '找到仍在重复的模式，而不是追究谁对谁错。', 120, 500),
      p(2, '现在', '当前处境的主要能量。', '先确认问题真的如你描述的那样吗？', 250, 350),
      p(3, '隐藏因素', '表面之下尚未被看见的部分。', '它可能来自潜意识、他人立场或未说出口的需要。', 375, 235),
      p(4, '核心', '整个问题的关键枢纽。', '如果只能带走一条讯息，这张牌要你记住什么？', 500, 190),
      p(5, '阻碍', '让局面难以推进的主要阻力。', '把外部阻力与内在抗拒分别列出来。', 625, 235),
      p(6, '他人影响', '相关他人的态度或环境力量。', '哪些影响在你的控制范围内？', 750, 350),
      p(7, '可能结果', '当前趋势合流后的方向。', '结果不是命令，而是提醒你调整行动的信号。', 880, 500)
    ],
    connections: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6]]
  },
  {
    ...base,
    id: 'celtic-cross', name: '凯尔特十字', en: 'Celtic Cross', category: '经典', difficulty: '高级', cardCount: 10,
    description: '以十字与权杖结构做全景分析，适合复杂问题、长期课题与多因素交织的处境。',
    useCases: ['复杂问题', '长期课题', '全面复盘'],
    positions: [
      p(1, '现状', '问题的核心状态与当前能量。', '先描述最突出的张力，不急着寻找解法。', 380, 340),
      p(2, '挑战', '横切现状的阻力、互补力量或未被整合的部分。', '它可能不是敌人，而是让局面保持平衡的另一极。', 420, 340, 90),
      p(3, '根基', '潜意识、深层原因与支撑现状的底层结构。', '观察那些不愿被说出口却一直影响选择的因素。', 380, 555),
      p(4, '近期过去', '正在离开、但仍有余波的影响。', '什么正在结束？它留下了什么经验？', 195, 340),
      p(5, '目标', '意识层面追求的理想、目标或期待。', '这个目标真的是你的，还是外界替你设定的？', 565, 340),
      p(6, '近期未来', '即将进入的能量与可预期的发展。', '下一步会先出现在哪里：关系、工作还是内在状态？', 735, 340),
      p(7, '自我', '问卜者此刻的姿态、能力与盲点。', '你在这件事中扮演什么角色？', 840, 145),
      p(8, '环境', '他人、组织与外部条件构成的环境。', '哪些外部力量值得借力，哪些需要设边界？', 840, 300),
      p(9, '希望与恐惧', '期待与担忧共用的心理焦点。', '你最希望发生什么？最害怕发生什么？两者是否指向同一件事？', 840, 455),
      p(10, '结果', '当前多方力量合流后的趋势方向。', '结果可以被行动改变；回到前九张，找出最可调整的杠杆。', 840, 610)
    ],
    connections: [[0, 2], [0, 3], [0, 4], [0, 5], [0, 6], [5, 9]]
  }
];

fs.writeFileSync(path.join(dataDir, 'spreads.json'), JSON.stringify(spreads, null, 2), 'utf8');
console.log(`Generated ${cards.length} cards and ${spreads.length} spreads.`);
