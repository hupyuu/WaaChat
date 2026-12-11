import { requireAgent } from '@/lib/auth';
import { handleApiError, ok } from '@/lib/http';
import { listOnlineVisitors, ONLINE_WINDOW_SEC } from '@/lib/repos/presence';

export const dynamic = 'force-dynamic';

/** 在线访客列表（实时追踪） */
export async function GET(req: Request) {
  try {
    await requireAgent();
    const url = new URL(req.url);
    const siteId = Number(url.searchParams.get('siteId') || 0);
    const visitors = await listOnlineVisitors(Number.isFinite(siteId) && siteId > 0 ? siteId : undefined);
    return ok({ visitors, windowSec: ONLINE_WINDOW_SEC });
  } catch (err) {
    return handleApiError(err);
  }
}
