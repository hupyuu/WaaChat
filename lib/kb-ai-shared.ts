/**
 * 「AI 添加知识库」前后端共用的常量（客户端可安全 import）。
 * 不要从这里 import 任何会拉进 db / mysql2 的服务端模块。
 */
export const AI_KB_MAX_ENTRIES_PER_RUN = 100;
export const AI_KB_PROMPT_MAX_LEN = 4000;
export const DEFAULT_AI_KB_PROMPT =
  '我的网站是***，请读取网站信息帮我生成客服用的问答知识库，用于AI机器人给客户解答';
