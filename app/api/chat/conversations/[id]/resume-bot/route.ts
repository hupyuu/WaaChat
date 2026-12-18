import { BOT_RESUME_TEXT } from '@/lib/bot';
import { corsHeaders, fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { publishChatEvent, publishDeskEvent } from '@/lib/realtime';
import {
  addMessage,
  getConversationById,
  resumeBotConversation,
} from '@/lib/repos/conversations';
import { getQueueInfo } from '@/lib/repos/routing';
import { getSiteById } from '@/lib/repos/sites';
import { authorizeVisitor } from '@/lib/visitor-auth';

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req.headers.get('origin')) });
}

/**
 * 访客手动「结束人工客服」→ 回到机器人对话。
 * 状态 queued/active/offline → bot，释放负责人（assigned_agent_id 清空）；
 * human_handoff_at 保留，desk 的「进行中」仍会显示这类 bot 会话，人工可以继续后台介入。
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const headers = corsHeaders(req.headers.get('origin'));
  try {
    const id = parseIntId((await ctx.params).id);
    const { conv } = await authorizeVisitor(req, id);

    if (conv.status === 'bot') {
      return ok(
        {
          resumed: false,
          conversation: conv,
          message: null,
          queue: await getQueueInfo(conv.id, conv.siteId),
        },
        200,
        headers,
      );
    }
    if (conv.status === 'resolved') return fail('会话已结束', 400, undefined, headers);

    const site = await getSiteById(conv.siteId);
    if (!site) return fail('站点不存在', 404, undefined, headers);
    if (site.widgetConfig.botEnabled === false) {
      return fail('机器人问答未启用', 400, undefined, headers);
    }

    const changed = await resumeBotConversation(conv.id);
    const current = (await getConversationById(conv.id)) ?? conv;
    if (!changed) {
      return ok(
        {
          resumed: false,
          conversation: current,
          message: null,
          queue: await getQueueInfo(conv.id, conv.siteId),
        },
        200,
        headers,
      );
    }

    const { message } = await addMessage({
      conversationId: conv.id,
      senderType: 'system',
      senderName: '系统',
      msgType: 'system',
      content: BOT_RESUME_TEXT,
      source: 'web',
    });

    await Promise.all([
      publishChatEvent(conv.id, { type: 'message.created', payload: { message } }),
      publishChatEvent(conv.id, { type: 'conversation.updated', payload: {} }),
      publishDeskEvent({
        type: 'conversation.updated',
        conversationId: conv.id,
        siteId: conv.siteId,
        payload: { message },
      }),
    ]);

    return ok(
      {
        resumed: true,
        conversation: (await getConversationById(conv.id)) ?? current,
        message,
        queue: await getQueueInfo(conv.id, conv.siteId),
      },
      200,
      headers,
    );
  } catch (err) {
    return handleApiError(err, headers);
  }
}
