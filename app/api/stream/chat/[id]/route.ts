import { corsHeaders, parseIntId } from '@/lib/http';
import { subscribeChatEvents } from '@/lib/realtime';
import { getConversationById, getVisitorById } from '@/lib/repos/conversations';

export const dynamic = 'force-dynamic';

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const headers = corsHeaders(req.headers.get('origin'));
  try {
    const id = parseIntId((await ctx.params).id);
    const conv = await getConversationById(id);
    if (!conv) return new Response('Not Found', { status: 404, headers });
    const visitor = await getVisitorById(conv.visitorId);
    const token = new URL(req.url).searchParams.get('visitorToken') || '';
    if (!visitor || token !== visitor.visitorToken) {
      return new Response('Unauthorized', { status: 401, headers });
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        const send = (event: string, data: unknown) => {
          try {
            controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
          } catch {
            // closed
          }
        };
        send('connected', { conversationId: id });
        const unsub = subscribeChatEvents(id, (ev) => send(ev.type, ev));
        const ping = setInterval(() => {
          try {
            controller.enqueue(encoder.encode(': ping\n\n'));
          } catch {
            clearInterval(ping);
          }
        }, 25_000);

        req.signal.addEventListener('abort', () => {
          clearInterval(ping);
          unsub();
          try {
            controller.close();
          } catch {
            // ignore
          }
        });
      },
    });

    return new Response(stream, {
      headers: {
        ...headers,
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  } catch {
    return new Response('Bad Request', { status: 400, headers });
  }
}
