import { requireAgent } from '@/lib/auth';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { getConversationById, getVisitorById, listMessages } from '@/lib/repos/conversations';

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAgent();
    const id = parseIntId((await ctx.params).id);
    const conv = await getConversationById(id);
    if (!conv) return fail('会话不存在', 404);
    const [messages, visitor] = await Promise.all([
      listMessages(id, true),
      getVisitorById(conv.visitorId),
    ]);
    return ok({ conversation: conv, messages, visitor });
  } catch (err) {
    return handleApiError(err);
  }
}
