import { corsHeaders, fail, handleApiError, ok } from '@/lib/http';
import {
  markSessionLeft,
  prunePresence,
  recordPageview,
  upsertPresenceSession,
} from '@/lib/repos/presence';
import { publishDeskEvent } from '@/lib/realtime';
import { clientIpFromHeaders, parseUserAgent } from '@/lib/user-agent';
import { resolveVisitorIdentity } from '@/lib/visitor-identity';

export const dynamic = 'force-dynamic';

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req.headers.get('origin')) });
}

/**
 * 访客在线心跳 / 浏览轨迹上报（由 widget.js 在**宿主页面**上报，不依赖懒加载的聊天 iframe）
 * body: { siteKey, token?, visitorToken?, sessionKey, event?: 'heartbeat'|'pageview'|'leave',
 *         pageUrl?, pageTitle?, referrer? }
 */
export async function POST(req: Request) {
  const headers = corsHeaders(req.headers.get('origin'));
  try {
    const body = (await req.json()) as {
      siteKey?: string;
      token?: string;
      visitorToken?: string;
      sessionKey?: string;
      event?: 'heartbeat' | 'pageview' | 'leave';
      pageUrl?: string;
      pageTitle?: string;
      referrer?: string;
    };
    if (!body.sessionKey?.trim()) return fail('缺少 sessionKey', 400, undefined, headers);

    const ident = await resolveVisitorIdentity({
      siteKey: body.siteKey,
      token: body.token,
      visitorToken: body.visitorToken,
      pageUrl: body.pageUrl,
    });
    if (!ident.ok) return fail(ident.message, ident.status, undefined, headers);
    const { site, visitor } = ident;

    const event = body.event || 'heartbeat';
    const sessionKey = body.sessionKey.trim();

    if (event === 'leave') {
      await markSessionLeft(site.id, sessionKey);
      await publishDeskEvent({
        type: 'visitor.left',
        siteId: site.id,
        visitorId: visitor.id,
        payload: { sessionKey, visitorName: visitor.name },
      });
      return ok({ visitorId: visitor.id, online: false }, 200, headers);
    }

    const ua = parseUserAgent(req.headers.get('user-agent'));
    const ip = clientIpFromHeaders(req.headers);
    const pageUrl = body.pageUrl || '';
    const pageTitle = body.pageTitle || '';

    const { isNew, pageChanged } = await upsertPresenceSession({
      siteId: site.id,
      visitorId: visitor.id,
      sessionKey,
      pageUrl,
      pageTitle,
      referrer: body.referrer || '',
      device: ua.device,
      browser: ua.browser,
      os: ua.os,
      ip,
    });

    if (event === 'pageview') {
      await recordPageview({ siteId: site.id, visitorId: visitor.id, sessionKey, pageUrl, pageTitle });
      await publishDeskEvent({
        type: 'visitor.pageview',
        siteId: site.id,
        visitorId: visitor.id,
        payload: { sessionKey, pageUrl, pageTitle, visitorName: visitor.name },
      });
    } else if (isNew || pageChanged) {
      await publishDeskEvent({
        type: 'visitor.presence',
        siteId: site.id,
        visitorId: visitor.id,
        payload: { sessionKey, pageUrl, pageTitle, device: ua.device, browser: ua.browser, os: ua.os, visitorName: visitor.name },
      });
    }

    if (Math.random() < 0.02) void prunePresence().catch(() => undefined);

    return ok({ visitorId: visitor.id, visitorToken: visitor.visitorToken, online: true }, 200, headers);
  } catch (err) {
    return handleApiError(err, headers);
  }
}
