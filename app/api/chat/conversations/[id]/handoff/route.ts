import { transferBotToHuman } from '@/lib/bot';
import { corsHeaders, handleApiError, ok, parseIntId } from '@/lib/http';
import { getQueueInfo } from '@/lib/repos/routing';
import { authorizeVisitor } from '@/lib/visitor-auth';

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req.headers.get('origin')) });
}

/**
 * 访客在机器人会话里点「转人工客服」→ 排队给人工。
 * 幂等：会话已经不是机器人模式时只回当前状态（不重复写系统消息 / 不重复通知）。
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const headers = corsHeaders(req.headers.get('origin'));
  try {
    const id = parseIntId((await ctx.params).id);
    const { conv, visitor } = await authorizeVisitor(req, id);

    if (conv.status !== 'bot') {
      const queue = await getQueueInfo(conv.id, conv.siteId);
      return ok(
        {
          handoff: false,
          conversation: conv,
          message: null,
          queue,
          offline: conv.status === 'offline',
          ticket: null,
        },
        200,
        headers,
      );
    }

    const result = await transferBotToHuman({
      conversationId: conv.id,
      siteId: conv.siteId,
      visitorId: visitor.id,
      visitorName: visitor.name || '访客',
      visitorContact: visitor.phone || visitor.email || '',
    });
    return ok(
      {
        handoff: result.changed,
        conversation: result.conversation,
        message: result.message,
        queue: result.queue,
        offline: result.offline,
        ticket: result.ticket,
      },
      200,
      headers,
    );
  } catch (err) {
    return handleApiError(err, headers);
  }
}
