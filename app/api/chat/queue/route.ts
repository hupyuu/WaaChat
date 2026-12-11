import { corsHeaders, fail, handleApiError, ok } from '@/lib/http';
import { queryOne } from '@/lib/db';
import { getQueueInfo } from '@/lib/repos/routing';
import { resolveVisitorIdentity } from '@/lib/visitor-identity';
import { getConversationById } from '@/lib/repos/conversations';

export const dynamic = 'force-dynamic';

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req.headers.get('origin')) });
}

/**
 * V1.5 · 批次 3：访客侧排队状态
 * GET /api/chat/queue?siteKey=xxx&visitorToken=yyy[&conversationId=123]
 * 只读，不会创建会话；conversationId 缺省时取该访客当前未结束的会话。
 */
export async function GET(req: Request) {
  const headers = corsHeaders(req.headers.get('origin'));
  try {
    const sp = new URL(req.url).searchParams;
    const siteKey = sp.get('siteKey') || '';
    const visitorToken = req.headers.get('x-visitor-token') || sp.get('visitorToken') || '';
    if (!visitorToken) return fail('请先登录', 401, 'UNAUTHORIZED', headers);

    const identity = await resolveVisitorIdentity({ siteKey, visitorToken });
    if (!identity.ok) return fail(identity.message, identity.status, undefined, headers);

    let conversationId = Number(sp.get('conversationId') || 0);
    if (!Number.isFinite(conversationId) || conversationId <= 0) conversationId = 0;

    // 访客当前未结束的会话（queued / active / offline）
    if (conversationId <= 0) {
      const conv = await queryOne<{ id: number }>(
        `SELECT id FROM lc_conversations
          WHERE site_id = ? AND visitor_id = ? AND status IN ('queued','active','offline')
          ORDER BY id DESC LIMIT 1`,
        [identity.site.id, identity.visitor.id],
      );
      conversationId = conv?.id ?? 0;
    }

    if (conversationId <= 0) {
      return ok(
        { status: 'none', queued: false, position: 0, waitingCount: 0, assignedAgentName: null },
        200,
        headers,
      );
    }

    const conv = await getConversationById(conversationId);
    if (!conv || conv.visitorId !== identity.visitor.id || conv.siteId !== identity.site.id) {
      return fail('会话不存在', 404, undefined, headers);
    }

    const queue = await getQueueInfo(conversationId, identity.site.id);
    if (!queue) return fail('会话不存在', 404, undefined, headers);
    return ok(queue, 200, headers);
  } catch (err) {
    return handleApiError(err, headers);
  }
}
