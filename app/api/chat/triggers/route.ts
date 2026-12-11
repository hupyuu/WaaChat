import { corsHeaders, fail, handleApiError, ok } from '@/lib/http';
import { listEligibleTriggers } from '@/lib/repos/triggers';
import { resolveVisitorIdentity } from '@/lib/visitor-identity';

export const dynamic = 'force-dynamic';

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req.headers.get('origin')) });
}

/**
 * 访客拉取「当前页面上还没触发过」的自动问候 / 触发器规则
 * GET /api/chat/triggers?siteKey=&token=&visitorToken=&sessionKey=&pageUrl=
 * 只读、不落库；真正展示时由 POST /api/chat/triggers/fire 原子认领。
 */
export async function GET(req: Request) {
  const headers = corsHeaders(req.headers.get('origin'));
  try {
    const url = new URL(req.url);
    const ident = await resolveVisitorIdentity({
      siteKey: url.searchParams.get('siteKey') || undefined,
      token: url.searchParams.get('token') || undefined,
      visitorToken: url.searchParams.get('visitorToken') || undefined,
      pageUrl: url.searchParams.get('pageUrl') || undefined,
    });
    if (!ident.ok) return fail(ident.message, ident.status, undefined, headers);
    const { site, visitor } = ident;

    const rules = await listEligibleTriggers({
      siteId: site.id,
      visitorId: visitor.id,
      sessionKey: (url.searchParams.get('sessionKey') || '').trim(),
      pageUrl: url.searchParams.get('pageUrl') || '',
    });

    return ok(
      {
        rules: rules.map((r) => ({
          id: r.id,
          name: r.name,
          event: r.event,
          delaySec: r.delaySec,
          message: r.message,
          agentName: r.agentName,
          autoOpen: r.autoOpen,
          oncePerVisitor: r.oncePerVisitor,
        })),
      },
      200,
      headers,
    );
  } catch (err) {
    return handleApiError(err, headers);
  }
}
