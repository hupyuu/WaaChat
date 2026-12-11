import { requireAdmin } from '@/lib/auth';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { deleteAgent, updateAgent } from '@/lib/repos/agents';

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
    const id = parseIntId((await ctx.params).id);
    const body = (await req.json()) as {
      displayName?: string;
      role?: 'owner' | 'admin' | 'agent';
      maxConcurrentChats?: number;
      isActive?: boolean;
      password?: string;
    };
    const agent = await updateAgent(id, body);
    return ok({ agent });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireAdmin();
    const id = parseIntId((await ctx.params).id);
    if (me.id === id) return fail('不能删除当前登录账号');
    await deleteAgent(id);
    return ok({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
