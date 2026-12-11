import { requireAdmin } from '@/lib/auth';
import { handleApiError, ok } from '@/lib/http';
import { getReportOverview, normalizeReportRange } from '@/lib/repos/reports';

export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/reports?from=YYYY-MM-DD&to=YYYY-MM-DD&siteId=&slaSec=
 * 报表中心概览（KPI + 趋势 + 客服绩效 + 满意度 + 来源/标签/时段分布）
 */
export async function GET(req: Request) {
  try {
    await requireAdmin();
    const sp = new URL(req.url).searchParams;
    const range = await normalizeReportRange({
      siteId: sp.get('siteId') ? Number(sp.get('siteId')) : null,
      from: sp.get('from'),
      to: sp.get('to'),
      slaSec: sp.get('slaSec') ? Number(sp.get('slaSec')) : null,
    });
    const report = await getReportOverview(range);
    return ok({ report });
  } catch (err) {
    return handleApiError(err);
  }
}
