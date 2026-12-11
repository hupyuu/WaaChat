import { requireAdmin } from '@/lib/auth';
import { reloadChannel } from '@/lib/channels/pool';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { getChannelById, sanitizeChannelForAdmin } from '@/lib/repos/channels';

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
    const id = parseIntId((await ctx.params).id);
    const ch = await getChannelById(id);
    if (!ch) return fail('通道不存在', 404);
    await reloadChannel(id);
    const updated = await getChannelById(id);
    return ok({ channel: updated ? sanitizeChannelForAdmin(updated) : null });
  } catch (err) {
    return handleApiError(err);
  }
}
