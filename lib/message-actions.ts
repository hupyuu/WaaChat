import { publishChatEvent, publishDeskEvent, publishVisitorEvent } from './realtime';
import {
  editMessageContent,
  recallMessageById,
  refreshConversationPreview,
  type ConversationSummary,
  type MessageRecord,
} from './repos/conversations';

/**
 * V1.5 · 批次 5：消息编辑 / 撤回的共用落地逻辑
 * ------------------------------------------------------------
 * 鉴权、时间窗、来源校验由各自的 route 负责（工作台 / 访客端规则不同），
 * 这里只做「改库 → 刷新会话预览 → 三端广播」。
 */

/** 客服可编辑 / 可撤回自己消息的时间窗（秒） */
export const AGENT_EDIT_WINDOW_SEC = 15 * 60;
export const AGENT_RECALL_WINDOW_SEC = 15 * 60;
/** 访客只能撤回自己刚发的消息（秒） */
export const VISITOR_RECALL_WINDOW_SEC = 2 * 60;

export async function applyMessageAction(
  conv: ConversationSummary,
  messageId: number,
  action: 'edit' | 'recall',
  content?: string,
): Promise<MessageRecord> {
  const message =
    action === 'edit' ? await editMessageContent(messageId, content ?? '') : await recallMessageById(messageId);

  // 内部备注不进会话预览、也不下发给访客
  const preview = message.isInternalNote ? null : await refreshConversationPreview(conv.id);

  const payload = { message, preview };
  const jobs: Promise<void>[] = [
    publishDeskEvent({ type: 'message.updated', conversationId: conv.id, siteId: conv.siteId, payload }),
  ];
  if (!message.isInternalNote) {
    jobs.push(publishChatEvent(conv.id, { type: 'message.updated', payload }));
    jobs.push(
      publishVisitorEvent(conv.visitorId, {
        type: 'message.updated',
        conversationId: conv.id,
        siteId: conv.siteId,
        payload,
      }),
    );
    if (preview !== null) {
      // ⚠️ payload 里**不要**带 message —— 工作台的 conversation.updated 处理器会把 payload.message 当成新消息追加
      jobs.push(
        publishDeskEvent({
          type: 'conversation.updated',
          conversationId: conv.id,
          siteId: conv.siteId,
          payload: { lastMessagePreview: preview },
        }),
      );
    }
  }
  await Promise.all(jobs);
  return message;
}
