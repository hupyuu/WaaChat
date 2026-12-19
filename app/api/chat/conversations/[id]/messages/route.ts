import { notifySiteChannelsOnVisitorMessage } from '@/lib/channels/router';
import { corsHeaders, fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { publishChatEvent, publishDeskEvent } from '@/lib/realtime';
import { getQueueInfo, triggerRoutingSweep } from '@/lib/repos/routing';
import {
  addMessage,
  listMessages,
  type AttachmentItem,
} from '@/lib/repos/conversations';
import { authorizeVisitor } from '@/lib/visitor-auth';
import { handleOfflineCapture } from '@/lib/offline';
import { getSiteById } from '@/lib/repos/sites';
import { isHumanTransferRequest } from '@/lib/bot-match';
import { produceBotReply, transferBotToHuman } from '@/lib/bot';
import { clientIpFromHeaders } from '@/lib/user-agent';

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req.headers.get('origin')) });
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const headers = corsHeaders(req.headers.get('origin'));
  try {
    const id = parseIntId((await ctx.params).id);
    const { conv } = await authorizeVisitor(req, id);
    const [messages, queue] = await Promise.all([
      listMessages(conv.id, false),
      getQueueInfo(conv.id, conv.siteId),
    ]);
    return ok({ conversation: conv, messages, queue }, 200, headers);
  } catch (err) {
    return handleApiError(err, headers);
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const headers = corsHeaders(req.headers.get('origin'));
  try {
    const id = parseIntId((await ctx.params).id);
    const { conv, visitor } = await authorizeVisitor(req, id);
    const body = (await req.json()) as { content?: string; attachments?: AttachmentItem[] };
    const content = (body.content ?? '').trim();
    const attachments = Array.isArray(body.attachments) ? body.attachments.slice(0, 5) : [];
    if (!content && attachments.length === 0) {
      return fail('消息内容不能为空', 400, undefined, headers);
    }

    const isFirstVisitorMsg = !conv.lastMessagePreview;
    const { message } = await addMessage({
      conversationId: conv.id,
      senderType: 'visitor',
      senderId: String(visitor.id),
      senderName: visitor.name || '访客',
      content,
      attachments,
      source: 'web',
    });

    // 知识库机器人：status='bot' 的会话由机器人先答；不推工作台、不通知 IM、不跑分配 / 离线工单
    if (conv.status === 'bot') {
      await publishChatEvent(conv.id, { type: 'message.created', payload: { message } });
      const site = await getSiteById(conv.siteId);
      if (!site) throw new Error('站点不存在');

      // 附件（没有文字）不自动转人工：机器人同样走「答不出来 → 兜底 + 转人工链接」
      const wantsHuman = site.widgetConfig.botEnabled === false || isHumanTransferRequest(content);
      if (wantsHuman) {
        const handoff = await transferBotToHuman({
          conversationId: conv.id,
          siteId: conv.siteId,
          visitorId: visitor.id,
          visitorName: visitor.name || '访客',
          visitorContact: visitor.phone || visitor.email || '',
          lastVisitorText: content || '[图片/附件]',
        });
        return ok(
          {
            message,
            handoff: true,
            handoffMessage: handoff.message,
            conversation: handoff.conversation,
            queue: handoff.queue,
            offline: handoff.offline,
            ticket: handoff.ticket,
          },
          201,
          headers,
        );
      }

      const botMessage = await produceBotReply(site, conv.id, content, clientIpFromHeaders(req.headers));
      const queue = await getQueueInfo(conv.id, conv.siteId);
      return ok({ message, botMessage, queue, offline: false, ticket: null }, 201, headers);
    }

    await Promise.all([
      publishChatEvent(conv.id, { type: 'message.created', payload: { message } }),
      publishDeskEvent({
        type: isFirstVisitorMsg ? 'conversation.created' : 'message.created',
        conversationId: conv.id,
        siteId: conv.siteId,
        payload: { message },
      }),
    ]);

    // V1.5 · 批次 7：非营业时间 + 无人接手 → 转成离线留言并建工单（不再触发自动分配）
    const offline = await handleOfflineCapture({
      conversationId: conv.id,
      siteId: conv.siteId,
      visitorId: visitor.id,
      visitorName: visitor.name,
      visitorContact: visitor.phone || visitor.email || '',
      content: content || '[图片/附件]',
    });

    if (!offline.captured) {
      // V1.5 · 批次 3：会话还在排队且无人接手时，立刻跑一轮分配（不等 15 秒的定时清扫）
      if (!conv.assignedAgentId) {
        void triggerRoutingSweep().catch(() => {});
      }

      void notifySiteChannelsOnVisitorMessage({
        siteId: conv.siteId,
        conversationId: conv.id,
        ticketNo: conv.ticketNo,
        visitorName: visitor.name,
        visitorContact: visitor.phone || visitor.email || '',
        messageText: content || '[图片/附件]',
        isNewConversation: isFirstVisitorMsg,
      });
    }

    const queue = await getQueueInfo(conv.id, conv.siteId);
    return ok(
      { message, queue, offline: offline.captured, ticket: offline.ticket },
      201,
      headers,
    );
  } catch (err) {
    return handleApiError(err, headers);
  }
}
