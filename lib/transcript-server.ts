import { queryOne } from './db';
import { getConversationById, listMessages, type ConversationSummary } from './repos/conversations';
import type { TranscriptInput } from './transcript';

/**
 * V1.5 · 批次 6：组装聊天记录导出数据（下载与邮件共用）
 * ------------------------------------------------------------
 * 导出时间用 **数据库时钟**（NOW()），保证和会话里的消息时间是同一套时区口径。
 */
export const TRANSCRIPT_MESSAGE_LIMIT = 500;

export async function buildTranscript(
  conversationId: number,
  opts: { includeInternal: boolean; exportedBy: string; intro?: string },
): Promise<(TranscriptInput & { conversation: ConversationSummary }) | null> {
  const conv = await getConversationById(conversationId);
  if (!conv) return null;

  const [messages, nowRow] = await Promise.all([
    listMessages(conversationId, true),
    queryOne<{ now: string }>('SELECT NOW() AS now'),
  ]);

  return {
    conversation: conv,
    messages,
    includeInternal: opts.includeInternal,
    exportedAt: String(nowRow?.now ?? ''),
    exportedBy: opts.exportedBy,
    intro: opts.intro,
    appUrl: (process.env.APP_URL || '').replace(/\/+$/, ''),
    truncated: messages.length >= TRANSCRIPT_MESSAGE_LIMIT,
  };
}
