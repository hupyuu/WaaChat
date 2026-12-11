import { requireAgent } from '@/lib/auth';
import { fail, handleApiError, ok } from '@/lib/http';
import { updateAgent } from '@/lib/repos/agents';
import { publishDeskEvent } from '@/lib/realtime';
import { triggerRoutingSweep } from '@/lib/repos/routing';

export async function PATCH(req: Request) {
  try {
    const me = await requireAgent();
    const body = (await req.json()) as { status?: 'online' | 'away' | 'offline' };
    if (!body.status || !['online', 'away', 'offline'].includes(body.status)) {
      return fail('无效状态');
    }
    const updated = await updateAgent(me.id, { status: body.status });

    // V1.5 · 批次 3：让工作台实时看到同事状态变化，并立刻跑一轮分配清扫
    // （上线 → 排队会话马上有人接；离线 → 自己名下未响应的会话被转走/退回队列）
    void publishDeskEvent({
      type: 'agent.status',
      payload: { agentId: me.id, displayName: updated.displayName, status: body.status },
    }).catch(() => {});
    void triggerRoutingSweep().catch(() => {});

    return ok({ agent: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
