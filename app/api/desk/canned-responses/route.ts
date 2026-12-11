import { requireAgent } from '@/lib/auth';
import { handleApiError, ok } from '@/lib/http';
import { listCannedResponses } from '@/lib/repos/conversations';

export async function GET(req: Request) {
  try {
    await requireAgent();
    const siteIdRaw = new URL(req.url).searchParams.get('siteId');
    const siteId = siteIdRaw ? Number(siteIdRaw) : undefined;
    const items = await listCannedResponses(siteId && !Number.isNaN(siteId) ? siteId : undefined);
    return ok({ items });
  } catch (err) {
    return handleApiError(err);
  }
}
