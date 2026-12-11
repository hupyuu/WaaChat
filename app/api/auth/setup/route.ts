import { setAgentSessionCookie } from '@/lib/auth';
import { fail, handleApiError, ok } from '@/lib/http';
import { countAgents, createAgent } from '@/lib/repos/agents';

export async function POST(req: Request) {
  try {
    const total = await countAgents();
    if (total > 0) return fail('系统已完成初始化，请直接登录', 409);
    const body = (await req.json()) as { username?: string; password?: string; displayName?: string };
    const agent = await createAgent({
      username: body.username || '',
      password: body.password || '',
      displayName: body.displayName || '超级管理员',
      role: 'owner',
    });
    await setAgentSessionCookie(agent.id, agent.role);
    return ok({ agent }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
