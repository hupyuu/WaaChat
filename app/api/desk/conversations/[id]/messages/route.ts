import { requireAgent } from '@/lib/auth';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { publishChatEvent, publishDeskEvent } from '@/lib/realtime';
import {
  addMessage,
  claimConversation,
  getConversationById,
  type AttachmentItem,
} from '@/lib/repos/conversations';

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
      await claimConversation(id, me.id);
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
      await publishChatEvent(id, { type: 'message.created', payload: { message } });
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
