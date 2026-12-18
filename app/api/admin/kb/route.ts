import { requireAdmin } from '@/lib/auth';
import { fail, handleApiError, ok } from '@/lib/http';
import { createKbEntry, listKbEntries } from '@/lib/repos/kb';
import { getSiteById } from '@/lib/repos/sites';

/** GET /api/admin/kb?siteId= → { entries }（siteId 省略 = 全部站点） */
export async function GET(req: Request) {
  try {
    await requireAdmin();
    const raw = new URL(req.url).searchParams.get('siteId');
    let siteId: number | undefined;
    if (raw !== null && raw !== '') {
      const n = Number(raw);
      if (!Number.isInteger(n) || n <= 0) return fail('无效的站点 ID');
      siteId = n;
    }
    return ok({ entries: await listKbEntries(siteId) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    await requireAdmin();
    const body = (await req.json()) as {
      siteId?: number | string;
      question?: string;
      answer?: string;
      keywords?: string;
      category?: string;
      sortOrder?: number;
      isActive?: boolean;
    };
    const siteId = Number(body.siteId);
    if (!Number.isInteger(siteId) || siteId <= 0) return fail('请选择站点');
    const site = await getSiteById(siteId);
    if (!site) return fail('站点不存在', 404);
    const entry = await createKbEntry({
      siteId,
      question: body.question ?? '',
      answer: body.answer ?? '',
      keywords: body.keywords ?? '',
      category: body.category ?? '',
      sortOrder: body.sortOrder,
      isActive: body.isActive,
    });
    return ok({ entry }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
