import { requireAgent } from '@/lib/auth';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { publishChatEvent, publishDeskEvent, publishVisitorEvent } from '@/lib/realtime';
import { getConversationById } from '@/lib/repos/conversations';

export const dynamic = 'force-dynamic';

/**
 * V1.5 · 批次 5：客服「正在输入」→ 广播给访客端与其它客服。
 * 客户端策略：首次敲键发一次，之后每 ~2s 续一次，停手 ~3s 或发送后发 `isTyping:false`。
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireAgent();
    const id = parseIntId((await ctx.params).id);
    const conv = await getConversationById(id);
    if (!conv) return fail('会话不存在', 404);

    const body = (await req.json().catch(() => ({}))) as { isTyping?: boolean };
    const isTyping = body.isTyping !== false;
    const payload = { agentId: me.id, agentName: me.displayName, isTyping };

    await Promise.all([
      publishChatEvent(conv.id, { type: 'agent.typing', payload }),
      publishVisitorEvent(conv.visitorId, {
        type: 'agent.typing',
        conversationId: conv.id,
        siteId: conv.siteId,
        payload,
      }),
      publishDeskEvent({ type: 'agent.typing', conversationId: conv.id, siteId: conv.siteId, payload }),
    ]);
    return ok({ isTyping });
  } catch (err) {
    return handleApiError(err);
  }
}
