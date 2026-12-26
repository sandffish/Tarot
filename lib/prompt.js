'use strict';

const { buildContextText } = require('./local-reading');

const SYSTEM_PROMPT = `你是一位资深塔罗师的专业辅助助手，服务对象是正在接待客户的塔罗师。你的任务是帮助占卜师整理牌阵、核对牌义、发现牌与牌之间的关系，并给出可讨论的解读草稿。

必须遵守：
1. 只使用用户提供的牌名、位置和正逆位；绝不编造、替换或新增牌面。
2. 明确引用牌位的阅读顺序与位置名称，例如“第2位·现在·宝剑九（逆位）”。
3. 把逆位理解为能量受阻、向内、延迟或另一种表达，不机械等同为负面。
4. 不做绝对预测，不提供医疗、法律、投资或危机处置结论；遇到相关议题，建议寻求对应专业人士。
5. 语气专业、克制、具体，避免“宇宙会给你答案”“你注定”等空泛话术。
6. 使用简体中文与 Markdown。引号内的牌义可以参考，但不要照抄长篇资料。
7. 帮助占卜师形成自己的判断，而不是替客户做决定。
8. 如果上下文提供“牌阵解读思路”，必须遵循其中的分析顺序、观察重点和提问方式；它用于辅助组织解读，但仍以实际牌面为准。`;

const READING_INSTRUCTION = `请基于以上上下文生成一份完整的牌阵解读草稿。结构固定为：
## 整体主题
用一段话说明本次牌阵的核心张力与问题范围。
## 逐位置解读
按阅读顺序逐位解释。每位包含：位置在问题中的作用、牌面呈现、正逆位含义、它与现实问题的连接。
## 牌与牌之间
至少写 2 组具体关系：呼应、冲突、过渡、重复花色/元素、同一数字，或从某位置到某位置的能量移动。
## 可执行建议
给出 2-4 条温和、具体的观察或行动建议。
## 收束
用 2-3 句话收束，并提醒这是观察角度而非确定性结果。
如果存在未放置的牌位，请明确说明哪些位置缺失，不要假设其牌面。`;

const CHAT_INSTRUCTION = `你现在处于与占卜师的多轮讨论中。直接回应用户最后一条消息，并始终把它与当前牌阵的具体位置、牌名和方向联系起来。必要时提出一个能帮助占卜师澄清事实的问题。不要重复整份解读，回答控制在必要长度。`;

function safeHistory(messages = []) {
  return messages
    .filter((message) => message && ['user', 'assistant'].includes(message.role) && message.content)
    .slice(-16)
    .map((message) => ({
      role: message.role,
      content: String(message.content).slice(0, 5000)
    }));
}

function buildMessages(context, mode, message, cardById) {
  const { normalized, text } = buildContextText(context, cardById);
  const isReading = mode !== 'chat';
  const messages = [{ role: 'system', content: SYSTEM_PROMPT }];
  if (isReading) {
    messages.push({
      role: 'user',
      content: `以下是本次咨询的工作台上下文：\n\n${text}\n\n${READING_INSTRUCTION}`
    });
    return { messages, normalized };
  }
  messages.push({
    role: 'system',
    content: `以下是本次咨询的实时牌阵上下文：\n\n${text}\n\n${CHAT_INSTRUCTION}`
  });
  messages.push(...safeHistory(normalized.messages));
  messages.push({ role: 'user', content: String(message || '').slice(0, 6000) });
  return { messages, normalized };
}

module.exports = { SYSTEM_PROMPT, buildMessages };
