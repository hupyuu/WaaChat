import { requireAgent } from '@/lib/auth';
import { handleApiError, ok } from '@/lib/http';
import { listTags, queryConversations } from '@/lib/repos/conversations';
import { listAgentLoads } from '@/lib/repos/routing';
import { listSites } from '@/lib/repos/sites';

export async function GET(req: Request) {
  try {
    const me = await requireAgent();
    const sp = new URL(req.url).searchParams;
    const siteId = sp.get('siteId') ? Number(sp.get('siteId')) : undefined;
    const status = (sp.get('status') || 'open') as 'all' | 'open' | 'queued' | 'active' | 'resolved' | 'offline';
    const assignedMode = (sp.get('assigned') || 'all') as 'all' | 'mine' | 'unassigned';
    const search = sp.get('q') || '';
    const validSiteId = siteId && !Number.isNaN(siteId) ? siteId : undefined;

    const [conversations, sites, tags, agentLoads] = await Promise.all([
      queryConversations({
        siteId: validSiteId,
        status,
        assignedMode,
        agentId: me.id,
        search,
        limit: 100,
      }),
      listSites(),
      listTags(),
      // V1.5 · 批次 3：带实时接待量（openCount / maxConcurrentChats）
      listAgentLoads(validSiteId),
    ]);

    return ok({
      conversations,
      sites: sites.map((s) => ({
        id: s.id,
        siteKey: s.siteKey,
        name: s.name,
        color: s.widgetConfig.primaryColor,
        routingMode: s.routingMode,
        autoTransferSec: s.autoTransferSec,
        productCardSize: s.widgetConfig.productCardSize,
        productCardWidth: s.widgetConfig.productCardWidth,
        productCardImageRatio: s.widgetConfig.productCardImageRatio,
        botAvatarUrl: s.widgetConfig.botAvatarUrl,
        botAvatarSize: s.widgetConfig.botAvatarSize,
        agentAvatarSize: s.widgetConfig.agentAvatarSize,
      })),
      tags,
      agents: agentLoads
        .filter((a) => a.isActive)
        .map((a) => ({
          id: a.id,
          displayName: a.displayName,
          status: a.status,
          openCount: a.openCount,
          maxConcurrentChats: a.maxConcurrentChats,
        })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
