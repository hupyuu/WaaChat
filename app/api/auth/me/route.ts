import { getCurrentAgent } from '@/lib/auth';
import { handleApiError, ok } from '@/lib/http';
import { countAgents } from '@/lib/repos/agents';

export async function GET() {
  try {
    const [agent, totalAgents] = await Promise.all([getCurrentAgent(), countAgents()]);
    return ok({ agent, needsSetup: totalAgents === 0 });
  } catch (err) {
    return handleApiError(err);
  }
}
