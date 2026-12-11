import { requireAdmin } from '@/lib/auth';
import { getChannelAdapter } from '@/lib/channels';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { getChannelById } from '@/lib/repos/channels';

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
    const id = parseIntId((await ctx.params).id);
    const ch = await getChannelById(id);
    if (!ch) return fail('通道不存在', 404);
    const adapter = getChannelAdapter(ch.provider);
    const result = await adapter.sendTest(ch);
    return ok(result);
  } catch (err) {
    return handleApiError(err);
  }
}
