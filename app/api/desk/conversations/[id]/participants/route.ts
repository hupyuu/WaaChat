import { requireAgent } from '@/lib/auth';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { publishChatEvent, publishDeskEvent, publishVisitorEvent } from '@/lib/realtime';
import { addMessage, getConversationById } from '@/lib/repos/conversations';
import { findAgentById } from '@/lib/repos/agents';
import { addParticipant, listParticipants, removeParticipant } from '@/lib/repos/participants';

export const dynamic = 'force-dynamic';

/**
 * V1.5 · 批次 5：@同事 / 多客服同会话。
 * 协作人 ≠ 负责人：`assigned_agent_id` 仍然决定归属、接待量与报表口径，
 * 协作人只是「被拉进来一起回」，不会抢单。
 */
async function broadcastParticipants(convId: number, siteId: number, visitorId: number) {
  const participants = await listParticipants(convId);
  await publishDeskEvent({
    type: 'participants.updated',
    conversationId: convId,
    siteId,
    payload: { participants },
  });
  // 访客端只关心「有客服加入/离开」的提示，不需要完整列表
  await Promise.all([
    publishChatEvent(convId, { type: 'participants.updated', payload: { participants } }),
    publishVisitorEvent(visitorId, {
      type: 'participants.updated',
      conversationId: convId,
      siteId,
      payload: { participants },
    }),
  ]);
  return participants;
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAgent();
    const id = parseIntId((await ctx.params).id);
    const conv = await getConversationById(id);
    if (!conv) return fail('会话不存在', 404);
    return ok({ participants: conv.participants });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireAgent();
    const id = parseIntId((await ctx.params).id);
    const conv = await getConversationById(id);
    if (!conv) return fail('会话不存在', 404);

    const body = (await req.json().catch(() => ({}))) as { agentId?: number };
    const agentId = Number(body.agentId);
    if (!Number.isInteger(agentId) || agentId <= 0) return fail('请选择要邀请的同事', 400);
    if (agentId === me.id) return fail('无需邀请自己', 400);
    if (conv.assignedAgentId === agentId) return fail('该客服已是会话负责人', 400);

    const target = await findAgentById(agentId);
    if (!target || !target.isActive) return fail('客服不存在或已停用', 400);

    const created = await addParticipant(conv.id, agentId, me.id);
    if (created) {
      const { message } = await addMessage({
        conversationId: conv.id,
        senderType: 'system',
        senderName: '系统',
        msgType: 'system',
        content: `${me.displayName} 邀请了 ${target.displayName} 加入会话`,
        source: 'desk',
      });
      await Promise.all([
        publishChatEvent(conv.id, { type: 'message.created', payload: { message } }),
        publishVisitorEvent(conv.visitorId, {
          type: 'message.created',
          conversationId: conv.id,
          siteId: conv.siteId,
          payload: { message },
        }),
        publishDeskEvent({
          type: 'message.created',
          conversationId: conv.id,
          siteId: conv.siteId,
          payload: { message },
        }),
      ]);
    }

    const participants = await broadcastParticipants(conv.id, conv.siteId, conv.visitorId);
    return ok({ participants, added: created }, created ? 201 : 200);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireAgent();
    const id = parseIntId((await ctx.params).id);
    const conv = await getConversationById(id);
    if (!conv) return fail('会话不存在', 404);

    const url = new URL(req.url);
    const agentId = Number(url.searchParams.get('agentId') ?? '');
    if (!Number.isInteger(agentId) || agentId <= 0) return fail('参数错误', 400);

    const isOwnerOfConv = conv.assignedAgentId === me.id;
    const isAdmin = me.role === 'owner' || me.role === 'admin';
    if (agentId !== me.id && !isOwnerOfConv && !isAdmin) {
      return fail('只有会话负责人或管理员可以移出协作人', 403);
    }

    const removed = await removeParticipant(conv.id, agentId);
    if (removed) {
      const target = await findAgentById(agentId);
      const who = agentId === me.id ? `${me.displayName} 离开了会话` : `${target?.displayName ?? '客服'} 被移出了会话`;
      const { message } = await addMessage({
        conversationId: conv.id,
        senderType: 'system',
        senderName: '系统',
        msgType: 'system',
        content: who,
        source: 'desk',
      });
      await Promise.all([
        publishChatEvent(conv.id, { type: 'message.created', payload: { message } }),
        publishVisitorEvent(conv.visitorId, {
          type: 'message.created',
          conversationId: conv.id,
          siteId: conv.siteId,
          payload: { message },
        }),
        publishDeskEvent({
          type: 'message.created',
          conversationId: conv.id,
          siteId: conv.siteId,
          payload: { message },
        }),
      ]);
    }

    const participants = await broadcastParticipants(conv.id, conv.siteId, conv.visitorId);
    return ok({ participants, removed });
  } catch (err) {
    return handleApiError(err);
  }
}
