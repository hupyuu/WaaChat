import { requireAgent } from '@/lib/auth';
import { handleApiError, ok, parseIntId } from '@/lib/http';
import { publishDeskEvent } from '@/lib/realtime';
import { getConversationById, markAgentRead } from '@/lib/repos/conversations';

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAgent();
    const id = parseIntId((await ctx.params).id);
    const conv = await getConversationById(id);
    await markAgentRead(id);
    if (conv) {
      await publishDeskEvent({ type: 'conversation.updated', conversationId: id, siteId: conv.siteId });
    }
    return ok({ read: true });
  } catch (err) {
    return handleApiError(err);
  }
}
