import { requireAgent } from '@/lib/auth';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { publishDeskEvent } from '@/lib/realtime';
import { getConversationById } from '@/lib/repos/conversations';
import { claimForAgent, publishAssignmentNotice } from '@/lib/repos/routing';

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireAgent();
    const id = parseIntId((await ctx.params).id);
    const conv = await getConversationById(id);
    if (!conv) return fail('会话不存在', 404);
    const body = (await req.json().catch(() => ({}))) as { agentId?: number };
    const targetAgentId = body.agentId && body.agentId > 0 ? body.agentId : me.id;

    // V1.5 · 批次 3：接待上限校验 + 原子归属变更（与定时自动分配并发安全）
    const result = await claimForAgent(id, targetAgentId);
    if (!result.ok) return fail(result.message || '接单失败', 409);

    const updated = await getConversationById(id);

    if (result.changed && result.siteId) {
      const targetName = updated?.assignedAgentName || '客服';
      const content = result.previousAgentId
        ? `会话已由客服「${result.previousAgentName || '同事'}」转接给客服「${targetName}」。`
        : `客服「${targetName}」已接入会话。`;
      await publishAssignmentNotice(id, result.siteId, content, {
        assignedAgentId: targetAgentId,
        assignedAgentName: targetName,
        reason: result.previousAgentId ? 'transfer' : 'assign',
      });
    } else {
      await publishDeskEvent({ type: 'conversation.updated', conversationId: id, siteId: conv.siteId });
    }

    return ok({ conversation: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
