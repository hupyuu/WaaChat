import { listMessages, type MessageRecord } from './repos/conversations';
import {
  normalizeAiModel,
  normalizeAiTimeout,
  validateAiBaseUrl,
  type SiteAiConfigRuntime,
} from './repos/ai-config';
import type { KbEntryRecord } from './repos/kb';
import type { SiteRecord } from './repos/sites';
import { AI_TRANSFER_MARKER, DEFAULT_AI_SYSTEM_PROMPT } from './ai-defaults';

export { AI_TRANSFER_MARKER, DEFAULT_AI_SYSTEM_PROMPT } from './ai-defaults';

/**
 * AI 模型回答（批次 G）—— OpenAI 兼容 /chat/completions。
 *
 * 约定：
 *  - 系统提示词 = 管理员配置（空则用默认）+ 当前站点启用的知识库条目 + 统一的转人工约定；
 *  - 历史只带最近 12 条（访客 = user；机器人 / 客服 = assistant；系统消息跳过）；
 *  - 模型答不出来时输出 `[[TRANSFER]]`，上层会改回「兜底回复 + 转人工链接」；
 *  - API 调用失败 / 超时 / 空内容 → 抛错，上层回退到知识库关键词匹配。
 */

const AI_MAX_REPLY_CHARS = 4000;
const AI_MAX_KB_CHARS = 4000;
const AI_KB_MAX_ENTRIES = 30;
const AI_HISTORY_MAX_MESSAGES = 12;
const AI_HISTORY_MAX_CHARS = 1200;

export interface AiReplyResult {
  kind: 'answer' | 'transfer';
  text: string;
}

export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiCallConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
  timeoutSec: number;
}

export interface AiCallOptions {
  /** 覆盖站点配置的聊天超时，用于知识库生成这类长耗时任务。 */
  timeoutSec?: number;
}

function messageTextForAi(m: MessageRecord): string {
  const content = (m.content || '').trim();
  const attachments = m.attachments ?? [];
  let note = '';
  if (attachments.length > 0) {
    note = attachments.some((a) => (a.mime || '').startsWith('image/')) ? '\n[同时发送了图片]' : '\n[同时发送了文件]';
  }
  if (content) return `${content.slice(0, AI_HISTORY_MAX_CHARS)}${note}`;
  if (attachments.length > 0) {
    return attachments.some((a) => (a.mime || '').startsWith('image/')) ? '[访客发送了图片]' : '[访客发送了文件]';
  }
  return '';
}

function buildHistory(messages: MessageRecord[]): AiChatMessage[] {
  const out: AiChatMessage[] = [];
  for (const m of messages) {
    if (m.senderType !== 'visitor' && m.senderType !== 'bot' && m.senderType !== 'agent') continue;
    const text = messageTextForAi(m);
    if (!text.trim()) continue;
    out.push({ role: m.senderType === 'visitor' ? 'user' : 'assistant', content: text });
  }
  return out.slice(-AI_HISTORY_MAX_MESSAGES);
}

function fillPrompt(template: string, site: SiteRecord, botName: string): string {
  return template.split('{siteName}').join(site.name || '本站').split('{botName}').join(botName);
}

function buildKbContext(entries: KbEntryRecord[]): string {
  const chunks: string[] = [];
  let total = 0;
  for (const e of entries.slice(0, AI_KB_MAX_ENTRIES)) {
    const q = (e.question || '').trim();
    const a = (e.answer || '').trim();
    if (!q && !a) continue;
    const chunk = `Q: ${q}\nA: ${a}`;
    if (total + chunk.length > AI_MAX_KB_CHARS) break;
    chunks.push(chunk);
    total += chunk.length;
  }
  return chunks.join('\n\n');
}

function buildSystemPrompt(site: SiteRecord, botName: string, customPrompt: string, entries: KbEntryRecord[]): string {
  const template = (customPrompt || '').trim() || DEFAULT_AI_SYSTEM_PROMPT;
  const prompt = fillPrompt(template, site, botName);
  const kb = buildKbContext(entries);
  return `${prompt}\n\n【知识库】\n${kb || '（暂无知识库条目）'}\n\n如果无法根据以上信息可靠回答，请只回复：${AI_TRANSFER_MARKER}`;
}

function chatCompletionsUrl(baseUrl: string): string {
  const base = baseUrl.replace(/\/+$/, '');
  return /\/chat\/completions$/i.test(base) ? base : `${base}/chat/completions`;
}

function extractContent(data: unknown): string {
  const d = data as {
    choices?: Array<{
      text?: unknown;
      message?: { content?: unknown };
    }>;
  };
  const choice = d?.choices?.[0];
  const content = choice?.message?.content;
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
          return (part as { text: string }).text;
        }
        return '';
      })
      .join('')
      .trim();
  }
  if (typeof choice?.text === 'string') return choice.text.trim();
  return '';
}

function extractErrorDetail(text: string, apiKey: string): string {
  let detail = '';
  try {
    const j = JSON.parse(text) as { error?: { message?: unknown } | string; message?: unknown };
    if (typeof j?.error === 'string') detail = j.error;
    else if (j?.error && typeof j.error === 'object' && typeof j.error.message === 'string') detail = j.error.message;
    else if (typeof j?.message === 'string') detail = j.message;
  } catch {
    detail = text;
  }
  detail = String(detail || '')
    .replace(/\s+/g, ' ')
    .slice(0, 300);
  if (apiKey && detail.includes(apiKey)) detail = detail.split(apiKey).join('***');
  return detail;
}

export async function callChatCompletion(
  cfg: AiCallConfig,
  messages: AiChatMessage[],
  options?: AiCallOptions,
): Promise<string> {
  const apiKey = (cfg.apiKey || '').trim();
  if (!apiKey) throw new Error('请填写 API Key');
  const baseUrl = validateAiBaseUrl(cfg.baseUrl || '');
  const model = normalizeAiModel(cfg.model || '');
  const requestedTimeout = Number(options?.timeoutSec);
  const timeoutSec =
    Number.isFinite(requestedTimeout) && requestedTimeout > 0
      ? Math.min(Math.max(Math.floor(requestedTimeout), 3), 3600)
      : normalizeAiTimeout(cfg.timeoutSec);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutSec * 1000);
  const requestErrorMessage = (err: unknown): string => {
    if (controller.signal.aborted || (err as { name?: string })?.name === 'AbortError') {
      return 'AI 接口请求超时';
    }
    const msg = err instanceof Error ? err.message : '';
    return msg && !msg.includes(apiKey) ? `AI 接口请求失败：${msg}` : 'AI 接口请求失败';
  };

  try {
    let res: Response;
    try {
      res = await fetch(chatCompletionsUrl(baseUrl), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({ model, messages }),
        signal: controller.signal,
      });
    } catch (err) {
      throw new Error(requestErrorMessage(err));
    }

    let text: string;
    try {
      text = await res.text();
    } catch (err) {
      throw new Error(requestErrorMessage(err));
    }

    if (!res.ok) {
      const detail = extractErrorDetail(text, apiKey);
      throw new Error(detail ? `AI 接口返回 HTTP ${res.status}：${detail}` : `AI 接口返回 HTTP ${res.status}`);
    }
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('AI 接口返回格式不正确');
    }
    const content = extractContent(data);
    if (!content) throw new Error('AI 接口返回内容为空');
    return content;
  } finally {
    clearTimeout(timer);
  }
}

export async function generateAiReply(input: {
  site: SiteRecord;
  conversationId: number;
  text: string;
  config: SiteAiConfigRuntime;
  entries: KbEntryRecord[];
}): Promise<AiReplyResult> {
  const { site, conversationId, config, entries } = input;
  const botName = (site.widgetConfig.botName || '').trim() || '智能助手';
  const history = await listMessages(conversationId, false);
  const mapped = buildHistory(history);
  const current = (input.text || '').trim().slice(0, AI_HISTORY_MAX_CHARS);
  const last = mapped[mapped.length - 1];
  if (last?.role !== 'user' && current) mapped.push({ role: 'user', content: current });
  const messages: AiChatMessage[] = [
    { role: 'system', content: buildSystemPrompt(site, botName, config.systemPrompt, entries) },
    ...mapped.slice(-AI_HISTORY_MAX_MESSAGES),
  ];
  const raw = await callChatCompletion(config, messages);
  if (raw.includes(AI_TRANSFER_MARKER)) return { kind: 'transfer', text: '' };
  return { kind: 'answer', text: raw.slice(0, AI_MAX_REPLY_CHARS) };
}

/** 后台「测试连接」：发一条极短请求验证地址 / Key / 模型可用 */
export async function testAiConnection(cfg: AiCallConfig): Promise<{ reply: string }> {
  const reply = await callChatCompletion(cfg, [
    { role: 'system', content: 'You are a connection tester. Reply with OK only.' },
    { role: 'user', content: 'ping' },
  ]);
  return { reply: reply.slice(0, 200) };
}
