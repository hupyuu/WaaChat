import { getCurrentAgent } from '@/lib/auth';
import { subscribeDeskEvents } from '@/lib/realtime';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const agent = await getCurrentAgent();
  if (!agent) return new Response('Unauthorized', { status: 401 });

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
      send('connected', { agentId: agent.id });
      const unsub = subscribeDeskEvents((ev) => send(ev.type, ev));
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
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
