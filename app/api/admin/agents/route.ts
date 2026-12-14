import { requireAdmin } from '@/lib/auth';
import { handleApiError, ok } from '@/lib/http';
import { createAgent, listAgents } from '@/lib/repos/agents';

export async function GET() {
  try {
    await requireAdmin();
    return ok({ agents: await listAgents() });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    await requireAdmin();
    const body = (await req.json()) as {
      username?: string;
      password?: string;
      displayName?: string;
      role?: 'admin' | 'agent';
      maxConcurrentChats?: number;
      avatarUrl?: string;
      showAvatar?: boolean;
    };
    const agent = await createAgent({
      username: body.username || '',
      password: body.password || '',
      displayName: body.displayName || '',
      role: body.role === 'admin' ? 'admin' : 'agent',
      maxConcurrentChats: body.maxConcurrentChats ?? 10,
      avatarUrl: body.avatarUrl,
      showAvatar: body.showAvatar,
    });
    return ok({ agent }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
