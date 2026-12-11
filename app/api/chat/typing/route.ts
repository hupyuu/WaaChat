import { corsHeaders, fail, handleApiError, ok } from '@/lib/http';
import { getConversationById, getVisitorById } from '@/lib/repos/conversations';
import { setSessionTyping } from '@/lib/repos/presence';
import { publishDeskEvent } from '@/lib/realtime';

export const dynamic = 'force-dynamic';

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req.headers.get('origin')) });
}

/**
 * Sneak peek：访客正在输入的内容实时推给工作台
 * body: { conversationId, visitorToken, text }（text 为空表示停止输入）
 */
export async function POST(req: Request) {
  const headers = corsHeaders(req.headers.get('origin'));
  try {
    const body = (await req.json()) as {
      conversationId?: number;
      visitorToken?: string;
      text?: string;
    };
    const convId = Number(body.conversationId);
    if (!Number.isFinite(convId) || convId <= 0) return fail('无效的会话', 400, undefined, headers);
    if (!body.visitorToken) return fail('请先登录', 401, 'UNAUTHORIZED', headers);

    const conv = await getConversationById(convId);
    if (!conv) return fail('会话不存在', 404, undefined, headers);
    const visitor = await getVisitorById(conv.visitorId);
    if (!visitor || visitor.visitorToken !== body.visitorToken) {
      return fail('请先登录', 401, 'UNAUTHORIZED', headers);
    }

    const text = (body.text ?? '').replace(/\s+/g, ' ').slice(0, 500);
    await setSessionTyping(visitor.id, text);
    await publishDeskEvent({
      type: 'visitor.typing',
      siteId: conv.siteId,
      visitorId: visitor.id,
      conversationId: convId,
      payload: { text, visitorName: visitor.name },
    });

    return ok({ ok: true }, 200, headers);
  } catch (err) {
    return handleApiError(err, headers);
  }
}
