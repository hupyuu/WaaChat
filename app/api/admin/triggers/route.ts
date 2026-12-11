import { requireAdmin } from '@/lib/auth';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { createTrigger, listTriggers, type TriggerEvent } from '@/lib/repos/triggers';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireAdmin();
    const siteIdRaw = new URL(req.url).searchParams.get('siteId');
    const siteId = siteIdRaw ? parseIntId(siteIdRaw) : undefined;
    return ok({ items: await listTriggers(siteId) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    await requireAdmin();
    const body = (await req.json()) as {
      siteId?: number;
      name?: string;
      event?: TriggerEvent;
      delaySec?: number;
      pageMatch?: string;
      message?: string;
      agentName?: string;
      autoOpen?: boolean;
      oncePerVisitor?: boolean;
      enabled?: boolean;
      sortOrder?: number;
    };
    if (!body.siteId) return fail('请选择站点');
    const item = await createTrigger({
      siteId: Number(body.siteId),
      name: body.name,
      event: body.event,
      delaySec: body.delaySec,
      pageMatch: body.pageMatch,
      message: body.message || '',
      agentName: body.agentName,
      autoOpen: body.autoOpen,
      oncePerVisitor: body.oncePerVisitor,
      enabled: body.enabled,
      sortOrder: body.sortOrder,
    });
    return ok({ item }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
