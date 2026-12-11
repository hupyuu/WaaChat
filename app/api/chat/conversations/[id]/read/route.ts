import { corsHeaders, handleApiError, ok, parseIntId } from '@/lib/http';
import { getConversationById, getVisitorById, markVisitorRead } from '@/lib/repos/conversations';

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
    await markVisitorRead(id);
    return ok({ read: true }, 200, headers);
  } catch (err) {
    return handleApiError(err, headers);
  }
}
