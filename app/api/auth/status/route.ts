import { requireAgent } from '@/lib/auth';
import { fail, handleApiError, ok } from '@/lib/http';
import { updateAgent } from '@/lib/repos/agents';

export async function PATCH(req: Request) {
  try {
    const me = await requireAgent();
    const body = (await req.json()) as { status?: 'online' | 'away' | 'offline' };
    if (!body.status || !['online', 'away', 'offline'].includes(body.status)) {
      return fail('无效状态');
    }
    const updated = await updateAgent(me.id, { status: body.status });
    return ok({ agent: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
