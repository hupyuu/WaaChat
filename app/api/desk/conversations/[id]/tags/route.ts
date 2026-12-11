import { requireAgent } from '@/lib/auth';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { publishDeskEvent } from '@/lib/realtime';
import { getConversationById, toggleConversationTag } from '@/lib/repos/conversations';

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAgent();
    const id = parseIntId((await ctx.params).id);
    const conv = await getConversationById(id);
    if (!conv) return fail('会话不存在', 404);
    const body = (await req.json()) as { tagId?: number; attach?: boolean };
    if (!body.tagId) return fail('缺少 tagId');
    await toggleConversationTag(id, body.tagId, body.attach !== false);
    await publishDeskEvent({ type: 'conversation.updated', conversationId: id, siteId: conv.siteId });
    return ok({ conversation: await getConversationById(id) });
  } catch (err) {
    return handleApiError(err);
  }
}
