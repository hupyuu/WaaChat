import { requireAgent } from '@/lib/auth';
import { fail, handleApiError, ok } from '@/lib/http';
import {
  isSearchDate,
  isSearchQueryTooShort,
  normalizeSearchQuery,
  searchHistory,
  type SearchAssigned,
  type SearchStatus,
} from '@/lib/repos/search';

export const dynamic = 'force-dynamic';

const STATUS_VALUES = new Set<string>(['all', 'open', 'queued', 'active', 'resolved', 'offline']);
const ASSIGNED_VALUES = new Set<string>(['all', 'mine', 'unassigned']);

/**
 * V1.5 · 批次 6：历史全文检索
 *
 * GET /api/desk/search?q=关键词&siteId=&status=all&assigned=all&from=YYYY-MM-DD&to=YYYY-MM-DD&internal=1&limit=30
 * → { query, total, truncated, from, to, results: [...] }
 */
export async function GET(req: Request) {
  try {
    const me = await requireAgent();
    const sp = new URL(req.url).searchParams;

    const q = normalizeSearchQuery(sp.get('q'));
    if (!q) return fail('请输入搜索关键词');
    if (isSearchQueryTooShort(q)) return fail('关键词至少 2 个字符');

    const status = sp.get('status') || 'all';
    if (!STATUS_VALUES.has(status)) return fail('无效的状态筛选');
    const assigned = sp.get('assigned') || 'all';
    if (!ASSIGNED_VALUES.has(assigned)) return fail('无效的归属筛选');

    const from = sp.get('from');
    const to = sp.get('to');
    if (from && !isSearchDate(from)) return fail('起始日期格式应为 YYYY-MM-DD');
    if (to && !isSearchDate(to)) return fail('结束日期格式应为 YYYY-MM-DD');

    const siteIdRaw = Number(sp.get('siteId') || 0);
    const limitRaw = Number(sp.get('limit') || 0);

    const data = await searchHistory({
      query: q,
      siteId: Number.isInteger(siteIdRaw) && siteIdRaw > 0 ? siteIdRaw : undefined,
      status: status as SearchStatus,
      assigned: assigned as SearchAssigned,
      agentId: me.id,
      from,
      to,
      // 内部备注默认参与检索（这个接口只有客服能调），internal=0 可排除
      includeInternal: sp.get('internal') !== '0',
      limit: Number.isInteger(limitRaw) && limitRaw > 0 ? limitRaw : undefined,
    });

    return ok(data);
  } catch (err) {
    return handleApiError(err);
  }
}
