import { notifySiteChannelsOnVisitorMessage } from './channels/router';
import { execute } from './db';
import { handleOfflineCapture } from './offline';
import { publishChatEvent, publishDeskEvent } from './realtime';
import { isHumanTransferRequest, matchKb } from './bot-match';
import {
  addMessage,
  getConversationById,
  getLastVisitorMessage,
  getMessageById,
  handoffBotConversation,
  type AttachmentItem,
  type ConversationSummary,
  type MessageRecord,
} from './repos/conversations';
import { listKbEntries } from './repos/kb';
import { getSiteAiConfigRuntime } from './repos/ai-config';
import { releaseAiIpQuota, reserveAiIpQuota } from './repos/ai-usage';
import { generateAiReply } from './ai';
import { getQueueInfo, triggerRoutingSweep, type QueueInfo } from './repos/routing';
import { getSiteById, type SiteRecord } from './repos/sites';
import type { TicketRecord } from './repos/tickets';

export const DEFAULT_BOT_NAME = '智能助手';
export const DEFAULT_BOT_FALLBACK = '抱歉，我暂时没有找到相关答案。您可以换个说法，或点击「转人工客服」。';
export const BOT_HANDOFF_TEXT = '已为您转接人工客服，请稍候。';
export const BOT_RESUME_TEXT = '已结束人工客服，已切换回智能助手。';

export function resolveBotName(site: SiteRecord): string {
  const name = (site.widgetConfig.botName || '').trim().slice(0, 40);
  return name || DEFAULT_BOT_NAME;
}

export function resolveBotFallback(site: SiteRecord): string {
  const text = (site.widgetConfig.botFallback || '').trim().slice(0, 1000);
  return text || DEFAULT_BOT_FALLBACK;
}

/** 以机器人身份落一条回复（sender_type='bot'）：只推访客侧，不打扰人工工作台 */
async function addBotMessage(
  site: SiteRecord,
  conversationId: number,
  content: string,
  attachments?: AttachmentItem[],
): Promise<MessageRecord> {
  const { message } = await addMessage({
    conversationId,
    senderType: 'bot',
    senderId: 'bot',
    senderName: resolveBotName(site),
    msgType: 'text',
    content,
    attachments,
    source: 'web',
  });
  await publishChatEvent(conversationId, { type: 'message.created', payload: { message } });
  return message;
}

/**
 * 知识库问答：命中 → 返回对应答案；未命中 → 站点配置的兜底文案（默认提示可转人工）。
 * 机器人接待期间不写工作台未读、不通知 IM 通道、不跑自动分配 / 离线工单。
 */
export async function produceBotReply(
  site: SiteRecord,
  conversationId: number,
  text: string,
  clientIp?: string,
): Promise<MessageRecord> {
  const entries = await listKbEntries(site.id, { activeOnly: true });

  // 批次 G：站点启用 AI 模型时优先由 AI 生成回答（知识库作为参考资料）
  const aiConfig = await getSiteAiConfigRuntime(site.id);
  if (aiConfig.enabled) {
    // V1.9：单个 IP 每日 AI 回答上限（按站点 + IP + 当天统计）；超限直接回退知识库
    let allowed = true;
    let reserved = false;
    try {
      reserved = await reserveAiIpQuota(site.id, clientIp || '', aiConfig.dailyLimitPerIp);
      allowed = reserved;
    } catch (err) {
      // 用量统计失败不阻断聊天（放行，继续走 AI）
      console.error('[waachat] AI quota check failed:', err instanceof Error ? err.message : err);
    }
    if (allowed) {
      try {
        const ai = await generateAiReply({ site, conversationId, text, config: aiConfig, entries });
        if (ai.kind === 'answer' && ai.text) return addBotMessage(site, conversationId, ai.text);
        // 模型明确表示答不了（[[TRANSFER]]）→ 继续走下方知识库匹配 / 兜底 + 转人工链接
      } catch (err) {
        if (reserved) {
          try {
            await releaseAiIpQuota(site.id, clientIp || '');
          } catch (releaseErr) {
            console.error(
              '[waachat] AI quota release failed:',
              releaseErr instanceof Error ? releaseErr.message : releaseErr,
            );
          }
        }
        // AI 调用失败 / 超时 / 未配置好：静默回退到知识库关键词匹配
        console.error('[waachat] AI reply failed:', err instanceof Error ? err.message : err);
      }
    }
  }

  const matched = matchKb(entries, text);
  if (matched) return addBotMessage(site, conversationId, matched.entry.answer);
  // 答不出来时，在回复里带一个「转人工客服」动作按钮（不要提前一直显示转人工按钮）
  return addBotMessage(site, conversationId, resolveBotFallback(site), [
    {
      url: '',
      name: '转人工客服',
      mime: 'application/vnd.waachat.handoff',
      size: 0,
      handoff: true,
    },
  ]);
}

export interface BotHandoffResult {
  conversation: ConversationSummary;
  message: MessageRecord | null;
  queue: QueueInfo | null;
  offline: boolean;
  ticket: TicketRecord | null;
  /** false = 会话本来就不在机器人模式（幂等，不重复建消息/通知） */
  changed: boolean;
}

/**
 * 机器人会话转人工：
 *  - 原子状态 bot → queued（排队中），未读至少 1；
 *  - 站点离线 → 走现有离线留言（工单 + 回执 + 强提醒）；
 *  - 在线 → 写一条系统提示「已为您转接人工客服，请稍候。」，立刻跑一轮分配，
 *    通知 IM 通道并推工作台事件（工作台列表/提示音/桌面通知靠它）。
 */
export async function transferBotToHuman(input: {
  conversationId: number;
  siteId: number;
  visitorId: number;
  visitorName: string;
  visitorContact: string;
  lastVisitorText?: string | null;
}): Promise<BotHandoffResult> {
  const conv = await getConversationById(input.conversationId);
  if (!conv) throw new Error('会话不存在');

  if (conv.status !== 'bot') {
    return {
      conversation: conv,
      message: null,
      queue: await getQueueInfo(conv.id, input.siteId),
      offline: conv.status === 'offline',
      ticket: null,
      changed: false,
    };
  }

  const site = await getSiteById(input.siteId);
  if (!site) throw new Error('站点不存在');

  const lastVisitor = await getLastVisitorMessage(conv.id);
  const lastText = (input.lastVisitorText ?? lastVisitor?.content ?? '').trim();
  const changed = await handoffBotConversation(conv.id);
  if (!changed) {
    const current = (await getConversationById(conv.id)) as ConversationSummary;
    return {
      conversation: current,
      message: null,
      queue: await getQueueInfo(conv.id, input.siteId),
      offline: current.status === 'offline',
      ticket: null,
      changed: false,
    };
  }

  // 通知聊天窗刷新会话状态（机器人条消失 / 排队横幅出现），不依赖访客这次请求的页面
  await publishChatEvent(conv.id, { type: 'conversation.updated', payload: {} });

  // 工作台列表预览优先展示访客最后的问题（而不是机器人的兜底回复）
  if (lastVisitor) {
    const preview = (lastVisitor.content || '[图片/附件]').replace(/\s+/g, ' ').slice(0, 200);
    await execute('UPDATE lc_conversations SET last_message_preview = ?, last_message_at = NOW() WHERE id = ?', [
      preview,
      conv.id,
    ]);
  } else {
    await execute('UPDATE lc_conversations SET last_message_preview = ?, last_message_at = NOW() WHERE id = ?', [
      BOT_HANDOFF_TEXT,
      conv.id,
    ]);
  }

  // 离线留言：沿用现有「工单 + 系统回执 + IM 通道通知」流程
  const capture = await handleOfflineCapture({
    conversationId: conv.id,
    siteId: input.siteId,
    visitorId: input.visitorId,
    visitorName: input.visitorName,
    visitorContact: input.visitorContact,
    content: lastText || '访客请求转人工客服',
  });
  if (capture.captured) {
    const ack = capture.ackMessageId ? await getMessageById(capture.ackMessageId) : null;
    return {
      conversation: (await getConversationById(conv.id)) as ConversationSummary,
      message: ack,
      queue: await getQueueInfo(conv.id, input.siteId),
      offline: true,
      ticket: capture.ticket,
      changed: true,
    };
  }

  const { message: systemMessage } = await addMessage({
    conversationId: conv.id,
    senderType: 'system',
    senderName: '系统',
    msgType: 'system',
    content: BOT_HANDOFF_TEXT,
    source: 'web',
  });
  await publishChatEvent(conv.id, { type: 'message.created', payload: { message: systemMessage } });

  // 推工作台：conversation.created 会让列表刷新，带访客最后一条消息则触发提示音/桌面通知
  await publishDeskEvent({
    type: 'conversation.created',
    conversationId: conv.id,
    siteId: input.siteId,
    payload: { message: lastVisitor ?? systemMessage, ticketNo: conv.ticketNo },
  });

  void triggerRoutingSweep().catch(() => {});
  void notifySiteChannelsOnVisitorMessage({
    siteId: input.siteId,
    conversationId: conv.id,
    ticketNo: conv.ticketNo,
    visitorName: input.visitorName,
    visitorContact: input.visitorContact,
    messageText: lastText || '访客请求转人工客服',
    isNewConversation: true,
  }).catch((e) => console.error('[waachat] bot handoff notify error:', e));

  return {
    conversation: (await getConversationById(conv.id)) as ConversationSummary,
    message: systemMessage,
    queue: await getQueueInfo(conv.id, input.siteId),
    offline: false,
    ticket: null,
    changed: true,
  };
}

export function shouldAutoHandoffByText(text: string): boolean {
  return isHumanTransferRequest(text);
}
