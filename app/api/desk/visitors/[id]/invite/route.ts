import { requireAgent } from '@/lib/auth';
import { execute } from '@/lib/db';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { publishChatEvent, publishDeskEvent, publishVisitorEvent } from '@/lib/realtime';
import {
  addMessage,
  claimConversation,
  getConversationById,
  getOrCreateVisitorConversation,
  getVisitorById,
} from '@/lib/repos/conversations';
import { getSiteById } from '@/lib/repos/sites';

export const dynamic = 'force-dynamic';

/**
 * 客服主动向在线访客发起会话
 * body: { message: string }
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireAgent();
    const visitorId = parseIntId((await ctx.params).id);
    const visitor = await getVisitorById(visitorId);
    if (!visitor) return fail('访客不存在', 404);
    const site = await getSiteById(visitor.siteId);
    if (!site) return fail('站点不存在', 404);

    const body = (await req.json()) as { message?: string };
    const content = (body.message ?? '').trim().slice(0, 2000);
    if (!content) return fail('请输入要发送的消息');

    const convRef = await getOrCreateVisitorConversation({
      siteId: site.id,
      visitorId: visitor.id,
      ticketPrefix: site.widgetConfig.ticketPrefix,
    });

    if (convRef.isNew) {
      await execute('UPDATE lc_conversations SET invited_by_agent_id = ? WHERE id = ?', [me.id, convRef.id]);
    } else {
      const existing = await getConversationById(convRef.id);
      if (existing && !existing.assignedAgentId) await claimConversation(convRef.id, me.id);
    }

    const { message } = await addMessage({
      conversationId: convRef.id,
      senderType: 'agent',
      senderId: String(me.id),
      senderName: me.displayName,
      content,
      source: 'desk',
    });

    await publishChatEvent(convRef.id, { type: 'message.created', payload: { message } });
    await publishDeskEvent({
      type: convRef.isNew ? 'conversation.created' : 'message.created',
      conversationId: convRef.id,
      siteId: site.id,
      payload: { message, ticketNo: convRef.ticketNo, invitedByAgentId: me.id },
    });
    await publishVisitorEvent(visitor.id, {
      type: 'invite',
      conversationId: convRef.id,
      siteId: site.id,
      payload: {
        ticketNo: convRef.ticketNo,
        agentName: me.displayName,
        siteName: site.name,
        text: content.slice(0, 200),
      },
    });

    return ok(
      { conversationId: convRef.id, ticketNo: convRef.ticketNo, isNew: convRef.isNew, message },
      201,
    );
  } catch (err) {
    return handleApiError(err);
  }
}
