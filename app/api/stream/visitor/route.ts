import { corsHeaders, fail } from '@/lib/http';
import { subscribeVisitorEvents } from '@/lib/realtime';
import { resolveVisitorIdentity } from '@/lib/visitor-identity';

export const dynamic = 'force-dynamic';

/**
 * 访客侧 SSE（widget.js 在宿主页面建立，**不创建会话**）
 * 目前下发：客服主动邀请（invite）与客服新消息（message.created，用于折叠状态下的未读角标）
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const ident = await resolveVisitorIdentity({
    siteKey: url.searchParams.get('siteKey') || undefined,
    token: url.searchParams.get('token') || undefined,
    visitorToken: url.searchParams.get('visitorToken') || undefined,
  });
  if (!ident.ok) return fail(ident.message, ident.status, undefined, corsHeaders(req.headers.get('origin')));

  const visitorId = ident.visitor.id;
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          closed = true;
        }
      };

      send('connected', { visitorId, ts: Date.now() });

      const unsubscribe = subscribeVisitorEvents(visitorId, (ev) => send(ev.type, ev));
      const ping = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(': ping\n\n'));
        } catch {
          closed = true;
        }
      }, 25000);

      const cleanup = () => {
        closed = true;
        clearInterval(ping);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // already closed
        }
      };
      req.signal.addEventListener('abort', cleanup);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      ...corsHeaders(req.headers.get('origin')),
    },
  });
}
