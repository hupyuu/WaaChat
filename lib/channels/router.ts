import { publishChatEvent, publishDeskEvent } from '../realtime';
import { listChannelsForSite } from '../repos/channels';
import {
  addMessage,
  findConversationIdByBinding,
  getConversationById,
  getConversationByTicketNo,
  upsertConversationBinding,
  type ConversationSummary,
} from '../repos/conversations';
import { getSiteById } from '../repos/sites';
import { markTicketReplied } from '../repos/tickets';
import { getChannelAdapter } from './index';
import type { NormalizedInboundMessage } from './types';

const TICKET_REGEX = /#([A-Z0-9]{2,4}\d{8,14})/i;

export async function handleInboundImMessage(msg: NormalizedInboundMessage): Promise<{
  ok: boolean;
  ticketNo?: string;
  replyText: string;
}> {
  let text = msg.text.trim();
  // Strip leading @mentions from group chats
  text = text.replace(/^@\S+\s+/, '').trim();

  let conversation: ConversationSummary | null = null;
  const ticketMatch = TICKET_REGEX.exec(text);
  if (ticketMatch) {
    conversation = await getConversationByTicketNo(ticketMatch[1]);
    if (conversation) {
      text = text.replace(ticketMatch[0], '').trim();
    } else {
      const replyText = `未找到会话单号 #${ticketMatch[1]}，请核对单号后重试。`;
      if (msg.replyFn) await msg.replyFn(replyText);
      return { ok: false, replyText };
    }
  } else {
    const convId = await findConversationIdByBinding({
      channelId: msg.channelId,
      externalChatId: msg.isDirectChat || msg.externalThreadId ? msg.externalChatId : undefined,
      externalThreadId: msg.externalThreadId,
      replyToMsgId: msg.replyToMsgId,
    });
    if (convId) {
      conversation = await getConversationById(convId);
    }
  }

  if (!conversation) {
    const replyText = '请带上会话单号回复，格式：#单号 回复内容（例如 #WY202612111234 你好，已为您处理）。单聊或话题内首次带单号后会自动记住会话。';
    if (msg.replyFn) await msg.replyFn(replyText);
    return { ok: false, replyText };
  }

  if (!text) {
    const replyText = `已定位到会话 #${conversation.ticketNo}，请在单号后附上要发送给访客的文字内容。`;
    if (msg.replyFn) await msg.replyFn(replyText);
    return { ok: false, ticketNo: conversation.ticketNo, replyText };
  }

  const { message, duplicate } = await addMessage({
    conversationId: conversation.id,
    senderType: 'agent',
    senderId: msg.senderId || '',
    senderName: msg.senderName || `${msg.provider}客服`,
    content: text,
    source: msg.provider,
    externalMsgId: msg.externalMsgId || null,
  });

  if (duplicate) {
    return { ok: true, ticketNo: conversation.ticketNo, replyText: '' };
  }

  // Bind direct chat or thread so subsequent replies don't need #ticketNo
  if (msg.isDirectChat || msg.externalThreadId) {
    await upsertConversationBinding({
      conversationId: conversation.id,
      channelId: msg.channelId,
      externalChatId: msg.externalChatId,
      externalThreadId: msg.externalThreadId || '',
      externalMsgId: msg.externalMsgId || '',
    }).catch(() => {});
  }

  await Promise.all([
    publishChatEvent(conversation.id, { type: 'message.created', payload: { message } }),
    publishDeskEvent({
      type: 'message.created',
      conversationId: conversation.id,
      siteId: conversation.siteId,
      payload: { message },
    }),
  ]);
  // V1.5 · 批次 7：渠道侧客服回复离线留言 → 工单转「处理中」并记录最后回复时间
  void markTicketReplied(conversation.id).catch(() => {});

  const replyText = `✅ 已回复 [${conversation.siteName}] #${conversation.ticketNo}（${conversation.visitorName}）`;
  if (msg.replyFn) await msg.replyFn(replyText);
  return { ok: true, ticketNo: conversation.ticketNo, replyText };
}

const pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();

export async function notifySiteChannelsOnVisitorMessage(params: {
  siteId: number;
  conversationId: number;
  ticketNo: string;
  visitorName: string;
  visitorContact: string;
  messageText: string;
  isNewConversation: boolean;
  /** V1.5 · 批次 7：离线留言 —— 立刻推送（不等未读超时），并带「离线留言」前缀 */
  offline?: boolean;
}): Promise<void> {
  const [site, bindings] = await Promise.all([
    getSiteById(params.siteId),
    listChannelsForSite(params.siteId),
  ]);
  if (!site || bindings.length === 0) return;

  const baseUrl = (process.env.APP_URL || 'http://127.0.0.1:3003').replace(/\/+$/, '');
  const deskUrl = `${baseUrl}/desk?c=${params.conversationId}`;
  const messageText = params.offline ? `【离线留言】${params.messageText}` : params.messageText;

  for (const b of bindings) {
    const shouldImmediate = params.offline === true || (params.isNewConversation && b.notifyOnNew);
    const delaySec = shouldImmediate ? 0 : Math.max(0, b.unreadTimeoutSec ?? 30);
    const timerKey = `${params.conversationId}:${b.channel.id}`;

    const dispatch = async () => {
      pendingTimers.delete(timerKey);
      if (!shouldImmediate) {
        const latest = await getConversationById(params.conversationId);
        if (!latest || latest.unreadAgentCount === 0 || latest.status === 'resolved') {
          return; // Agent already read it in /desk — skip IM noise!
        }
      }
      const adapter = getChannelAdapter(b.channel.provider);
      const res = await adapter.sendNotification(b.channel, {
        ticketNo: params.ticketNo,
        conversationId: params.conversationId,
        siteName: site.name,
        siteKey: site.siteKey,
        visitorName: params.visitorName,
        visitorContact: params.visitorContact,
        messageText,
        deskUrl,
        isNewConversation: params.isNewConversation || params.offline === true,
        extraConfig: b.extraConfig,
      });
      if (!res.ok) {
        console.error(
          `[waachat] notify failed channel#${b.channel.id}(${b.channel.provider}) conv#${params.conversationId}: ${res.error || 'unknown'}`,
        );
      }
      if (res.ok && res.externalChatId && (res.externalThreadId || res.externalMsgId)) {
        await upsertConversationBinding({
          conversationId: params.conversationId,
          channelId: b.channel.id,
          externalChatId: res.externalChatId,
          externalThreadId: res.externalThreadId || '',
          externalMsgId: res.externalMsgId || '',
        }).catch(() => {});
      }
    };

    if (delaySec === 0) {
      void dispatch().catch((e) => console.error('[waachat] notify error:', e));
    } else {
      const prev = pendingTimers.get(timerKey);
      if (prev) clearTimeout(prev);
      pendingTimers.set(
        timerKey,
        setTimeout(() => {
          void dispatch().catch((e) => console.error('[waachat] delayed notify error:', e));
        }, delaySec * 1000),
      );
    }
  }
}
