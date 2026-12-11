import { setAgentSessionCookie } from '@/lib/auth';
import { fail, handleApiError, ok } from '@/lib/http';
import { authenticateAgent } from '@/lib/repos/agents';

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { username?: string; password?: string };
    if (!body.username || !body.password) return fail('请输入用户名和密码');
    const agent = await authenticateAgent(body.username, body.password);
    if (!agent) return fail('用户名或密码错误', 401);
    await setAgentSessionCookie(agent.id, agent.role);
    return ok({ agent });
  } catch (err) {
    return handleApiError(err);
  }
}
