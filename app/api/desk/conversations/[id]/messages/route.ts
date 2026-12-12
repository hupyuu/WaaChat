import { requireAgent } from '@/lib/auth';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { publishChatEvent, publishDeskEvent, publishVisitorEvent } from '@/lib/realtime';
import {
  addMessage,
  claimConversation,
  getConversationById,
  type AttachmentItem,
} from '@/lib/repos/conversations';
import { isParticipant } from '@/lib/repos/participants';
import { markTicketReplied } from '@/lib/repos/tickets';

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireAgent();
    const id = parseIntId((await ctx.params).id);
    const conv = await getConversationById(id);
    if (!conv) return fail('会话不存在', 404);

    const body = (await req.json()) as {
      content?: string;
      attachments?: AttachmentItem[];
      isInternalNote?: boolean;
    };
    const content = (body.content ?? '').trim();
    const attachments = Array.isArray(body.attachments) ? body.attachments.slice(0, 5) : [];
    const isInternalNote = Boolean(body.isInternalNote);
    if (!content && attachments.length === 0) return fail('消息内容不能为空');

    if (!conv.assignedAgentId && !isInternalNote) {
      // V1.5 · 批次 5：被 @ 进来的协作人可以直接回复，但**不能抢走负责人**（否则报表归属会被改掉）
      const collaborator = await isParticipant(id, me.id);
      if (!collaborator) await claimConversation(id, me.id);
    }

    const { message } = await addMessage({
      conversationId: id,
      senderType: 'agent',
      senderId: String(me.id),
      senderName: me.displayName,
      isInternalNote,
      content,
      attachments,
      source: 'desk',
    });

    if (!isInternalNote) {
      // V1.5 · 批次 7：客服回复离线留言 → 工单自动转「处理中」并记录最后回复时间
      void markTicketReplied(id).catch(() => {});
      await publishChatEvent(id, { type: 'message.created', payload: { message } });
      // 访客侧通道：让**折叠状态**下的 widget.js 也能弹出未读角标 / 邀请气泡
      await publishVisitorEvent(conv.visitorId, {
        type: 'message.created',
        conversationId: id,
        siteId: conv.siteId,
        payload: { message, ticketNo: conv.ticketNo },
      });
    }
    await publishDeskEvent({
      type: 'message.created',
      conversationId: id,
      siteId: conv.siteId,
      payload: { message },
    });

    return ok({ message }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
