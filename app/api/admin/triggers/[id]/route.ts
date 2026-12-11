import { requireAdmin } from '@/lib/auth';
import { handleApiError, ok, parseIntId } from '@/lib/http';
import { deleteTrigger, updateTrigger, type TriggerEvent } from '@/lib/repos/triggers';

export const dynamic = 'force-dynamic';

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
    const id = parseIntId((await ctx.params).id);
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
    const item = await updateTrigger(id, body);
    return ok({ item });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
    const id = parseIntId((await ctx.params).id);
    await deleteTrigger(id);
    return ok({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
