import { requireAgent } from '@/lib/auth';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { publishChatEvent, publishDeskEvent } from '@/lib/realtime';
import { getConversationById, setConversationStatus } from '@/lib/repos/conversations';

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAgent();
    const id = parseIntId((await ctx.params).id);
    const conv = await getConversationById(id);
    if (!conv) return fail('会话不存在', 404);
    const body = (await req.json()) as { status?: 'queued' | 'active' | 'resolved' | 'offline' };
    if (!body.status || !['queued', 'active', 'resolved', 'offline'].includes(body.status)) {
      return fail('无效状态');
    }
    await setConversationStatus(id, body.status);
    await Promise.all([
      publishChatEvent(id, { type: 'conversation.updated', payload: { status: body.status } }),
      publishDeskEvent({ type: 'conversation.updated', conversationId: id, siteId: conv.siteId }),
    ]);
    return ok({ conversation: await getConversationById(id) });
  } catch (err) {
    return handleApiError(err);
  }
}
