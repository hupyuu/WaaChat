import { corsHeaders, fail, handleApiError, ok } from '@/lib/http';
import { claimTriggerFire, getTriggerById } from '@/lib/repos/triggers';
import { resolveVisitorIdentity } from '@/lib/visitor-identity';

export const dynamic = 'force-dynamic';

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req.headers.get('origin')) });
}

/**
 * 访客认领一次触发器展示（原子幂等）
 * body: { siteKey, token?, visitorToken, sessionKey, triggerId }
 * 返回 { fired: true } 表示本次由该请求展示；{ fired: false } 表示别的标签页已经展示过。
 */
export async function POST(req: Request) {
  const headers = corsHeaders(req.headers.get('origin'));
  try {
    const body = (await req.json()) as {
      siteKey?: string;
      token?: string;
      visitorToken?: string;
      sessionKey?: string;
      triggerId?: number;
    };
    const triggerId = Number(body.triggerId);
    if (!Number.isInteger(triggerId) || triggerId <= 0) return fail('无效的 triggerId', 400, undefined, headers);

    const ident = await resolveVisitorIdentity({
      siteKey: body.siteKey,
      token: body.token,
      visitorToken: body.visitorToken,
    });
    if (!ident.ok) return fail(ident.message, ident.status, undefined, headers);
    const { site, visitor } = ident;

    const rule = await getTriggerById(triggerId);
    if (!rule || rule.siteId !== site.id || !rule.enabled) {
      return fail('触发器不存在或已停用', 404, undefined, headers);
    }

    const fired = await claimTriggerFire(rule, visitor.id, (body.sessionKey || '').trim());
    return ok({ fired, triggerId }, 200, headers);
  } catch (err) {
    return handleApiError(err, headers);
  }
}
