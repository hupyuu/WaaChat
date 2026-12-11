import { corsHeaders, fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { publishDeskEvent } from '@/lib/realtime';
import { getConversationById, getVisitorById, saveCsat } from '@/lib/repos/conversations';

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req.headers.get('origin')) });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const headers = corsHeaders(req.headers.get('origin'));
  try {
    const id = parseIntId((await ctx.params).id);
    const conv = await getConversationById(id);
    if (!conv) throw new Error('会话不存在');
    const visitor = await getVisitorById(conv.visitorId);
    const token = req.headers.get('x-visitor-token') || '';
    if (!visitor || token !== visitor.visitorToken) throw new Error('UNAUTHORIZED');
    const body = (await req.json()) as { score?: number; comment?: string };
    if (!body.score || body.score < 1 || body.score > 5) {
      return fail('评分须为 1~5 星', 400, undefined, headers);
    }
    await saveCsat(id, body.score, body.comment || '');
    await publishDeskEvent({ type: 'conversation.updated', conversationId: id, siteId: conv.siteId });
    return ok({ saved: true }, 200, headers);
  } catch (err) {
    return handleApiError(err, headers);
  }
}
