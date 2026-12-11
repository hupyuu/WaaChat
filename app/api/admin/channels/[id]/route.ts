import { requireAdmin } from '@/lib/auth';
import { reloadChannel, stopChannelRunner } from '@/lib/channels/pool';
import { handleApiError, ok, parseIntId } from '@/lib/http';
import {
  deleteChannel,
  sanitizeChannelForAdmin,
  updateChannel,
  type ChannelReceiveMode,
} from '@/lib/repos/channels';

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
    const id = parseIntId((await ctx.params).id);
    const body = (await req.json()) as {
      name?: string;
      receiveMode?: ChannelReceiveMode;
      config?: Record<string, string>;
      enabled?: boolean;
    };
    const ch = await updateChannel(id, body);
    await reloadChannel(ch.id);
    return ok({ channel: sanitizeChannelForAdmin(ch) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
    const id = parseIntId((await ctx.params).id);
    stopChannelRunner(id);
    await deleteChannel(id);
    return ok({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
