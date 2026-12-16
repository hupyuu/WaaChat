import { requireAgent } from '@/lib/auth';
import { handleApiError, ok } from '@/lib/http';
import { listProducts } from '@/lib/repos/products';

export async function GET(req: Request) {
  try {
    await requireAgent();
    const sp = new URL(req.url).searchParams;
    const rawSiteId = sp.get('siteId');
    const siteId = rawSiteId ? Number(rawSiteId) : null;
    const products = await listProducts({
      siteId: siteId && Number.isInteger(siteId) ? siteId : undefined,
      activeOnly: true,
    });
    return ok({ products });
  } catch (err) {
    return handleApiError(err);
  }
}
