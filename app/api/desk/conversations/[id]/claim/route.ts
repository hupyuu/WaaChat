import { requireAgent } from '@/lib/auth';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { publishDeskEvent } from '@/lib/realtime';
import { claimConversation, getConversationById } from '@/lib/repos/conversations';

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireAgent();
    const id = parseIntId((await ctx.params).id);
    const conv = await getConversationById(id);
    if (!conv) return fail('会话不存在', 404);
    const body = (await req.json().catch(() => ({}))) as { agentId?: number };
    const targetAgentId = body.agentId && body.agentId > 0 ? body.agentId : me.id;
    await claimConversation(id, targetAgentId);
    await publishDeskEvent({ type: 'conversation.updated', conversationId: id, siteId: conv.siteId });
    return ok({ conversation: await getConversationById(id) });
  } catch (err) {
    return handleApiError(err);
  }
}
