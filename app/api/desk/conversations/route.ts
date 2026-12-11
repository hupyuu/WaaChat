import { requireAgent } from '@/lib/auth';
import { handleApiError, ok } from '@/lib/http';
import { listAgents } from '@/lib/repos/agents';
import { listTags, queryConversations } from '@/lib/repos/conversations';
import { listSites } from '@/lib/repos/sites';

export async function GET(req: Request) {
  try {
    const me = await requireAgent();
    const sp = new URL(req.url).searchParams;
    const siteId = sp.get('siteId') ? Number(sp.get('siteId')) : undefined;
    const status = (sp.get('status') || 'open') as 'all' | 'open' | 'queued' | 'active' | 'resolved' | 'offline';
    const assignedMode = (sp.get('assigned') || 'all') as 'all' | 'mine' | 'unassigned';
    const search = sp.get('q') || '';

    const [conversations, sites, tags, agents] = await Promise.all([
      queryConversations({
        siteId: siteId && !Number.isNaN(siteId) ? siteId : undefined,
        status,
        assignedMode,
        agentId: me.id,
        search,
        limit: 100,
      }),
      listSites(),
      listTags(),
      listAgents(),
    ]);

    return ok({
      conversations,
      sites: sites.map((s) => ({
        id: s.id,
        siteKey: s.siteKey,
        name: s.name,
        color: s.widgetConfig.primaryColor,
      })),
      tags,
      agents: agents.filter((a) => a.isActive).map((a) => ({ id: a.id, displayName: a.displayName, status: a.status })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
