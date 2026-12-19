/**
 * AI 提示词相关常量（**不依赖任何服务端模块**）。
 * 客户端「查看系统默认提示词」弹窗需要读取默认模板，
 * 所以单独放在这里，避免把 `lib/ai.ts` 里的 db / repos 打进客户端包。
 */
export const AI_TRANSFER_MARKER = '[[TRANSFER]]';
export const DEFAULT_AI_SYSTEM_PROMPT =
  '你是「{siteName}」的在线客服智能助手「{botName}」。请使用与访客相同的语言，简洁、友好、准确地回答问题。\n回答时优先参考下方的「知识库」内容；不要编造知识库中没有的政策、价格、订单或退款承诺。';
