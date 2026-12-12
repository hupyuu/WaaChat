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
