import { notifySiteChannelsOnVisitorMessage } from './channels/router';
import { execute } from './db';
import { getBusinessState } from './business-hours';
import { publishChatEvent, publishDeskEvent } from './realtime';
import { addMessage, getConversationById } from './repos/conversations';
import { getSiteById } from './repos/sites';
import { createTicketForConversation, getTicketByConversationId, type TicketRecord } from './repos/tickets';

/**
 * V1.5 · 批次 7：离线留言捕获（工单 + 自动回执 + 渠道强提醒）
 * ------------------------------------------------------------
 * 触发点有两处，共用本模块：
 *  1. `POST /api/chat/offline` —— 访客在离线表单里提交留言；
 *  2. `POST /api/chat/conversations/[id]/messages` —— 离线期间直接发消息。
 *
 * 规则：
 *  - 只有「营业时间开关已开启 且 当前不在营业时间」才走离线流程；
 *  - 只有**无人接手**的会话（queued / offline）才会被降级成 `offline`，
 *    已有客服在聊（active / 已分配）时绝不打断；
 *  - 工单与会话 1:1，重复触发天然幂等（不会重复建单、不会重复发回执）。
 */

export interface OfflineCaptureInput {
  conversationId: number;
  siteId: number;
  visitorId: number;
  visitorName: string;
  visitorContact: string;
  content: string;
}

export interface OfflineCaptureResult {
  /** 会话被降级成 offline（或本来就是 offline） */
  captured: boolean;
  ticket: TicketRecord | null;
  ticketCreated: boolean;
  /** 本次是否发出了自动回执 */
  ackMessageId: number | null;
}

export async function handleOfflineCapture(
  input: OfflineCaptureInput,
): Promise<OfflineCaptureResult> {
  const none: OfflineCaptureResult = {
    captured: false,
    ticket: null,
    ticketCreated: false,
    ackMessageId: null,
  };

  const site = await getSiteById(input.siteId);
  if (!site) return none;

  const state = await getBusinessState(site.businessHours);
  if (!state.offline) return none;

  const conv = await getConversationById(input.conversationId);
  if (!conv) return none;
  // 已有客服在接待 → 正常聊天，不走离线留言
  if (conv.status === 'active' || conv.status === 'resolved' || conv.assignedAgentId) return none;

  // 排队中 / 机器人会话（离线表单复用）→ 离线留言（原子条件：仍无人接手）
  if (conv.status === 'queued' || conv.status === 'bot') {
    await execute(
      `UPDATE lc_conversations
          SET status = 'offline'
        WHERE id = ? AND status IN ('queued','bot') AND assigned_agent_id IS NULL`,
      [conv.id],
    );
  }

  // 工单已存在 → 幂等返回，不再重复回执 / 重复提醒
  const existing = await getTicketByConversationId(conv.id);
  if (existing) {
    return { captured: true, ticket: existing, ticketCreated: false, ackMessageId: null };
  }

  const { ticket, created } = await createTicketForConversation({
    conversationId: conv.id,
    siteId: conv.siteId,
    visitorId: input.visitorId,
    content: input.content || '[图片/附件]',
    contactName: input.visitorName,
    contactEmail: '',
    contactPhone: input.visitorContact,
    source: 'offline',
  });
  if (!created) {
    return { captured: true, ticket, ticketCreated: false, ackMessageId: null };
  }

  const ackText = `已收到您的留言，工单号 #${ticket.ticketNo}。我们会在上班后尽快联系您。`;
  const { message: ack } = await addMessage({
    conversationId: conv.id,
    senderType: 'system',
    senderName: '系统',
    msgType: 'system',
    content: ackText,
    source: 'web',
  });

  await Promise.all([
    publishChatEvent(conv.id, { type: 'message.created', payload: { message: ack } }),
    publishDeskEvent({
      type: 'conversation.created',
      conversationId: conv.id,
      siteId: conv.siteId,
      payload: { message: ack, offline: true, ticketId: ticket.id },
    }),
  ]);

  void notifySiteChannelsOnVisitorMessage({
    siteId: conv.siteId,
    conversationId: conv.id,
    ticketNo: conv.ticketNo,
    visitorName: input.visitorName,
    visitorContact: input.visitorContact,
    messageText: input.content || '[图片/附件]',
    isNewConversation: true,
    offline: true,
  }).catch((e) => console.error('[waachat] offline notify error:', e));

  return { captured: true, ticket, ticketCreated: true, ackMessageId: ack.id };
}
