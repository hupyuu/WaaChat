import { requireAdmin } from '@/lib/auth';
import { fail, handleApiError, ok } from '@/lib/http';
import { deleteProducts } from '@/lib/repos/products';

const MAX_BULK_DELETE = 1000;

function parseIds(raw: unknown): number[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const ids = Array.from(
    new Set(
      raw.map((value) =>
        typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN,
      ),
    ),
  );
  if (ids.some((id) => !Number.isInteger(id) || id <= 0)) return null;
  return ids;
}

/** POST /api/admin/products/bulk-delete { ids: number[] } → { deleted } */
export async function POST(req: Request) {
  try {
    await requireAdmin();
    const body = (await req.json().catch(() => ({}))) as { ids?: unknown };
    if (!Array.isArray(body.ids) || body.ids.length === 0) {
      return fail('请选择要删除的商品');
    }
    const ids = parseIds(body.ids);
    if (!ids) return fail('无效的 ID');
    if (ids.length > MAX_BULK_DELETE) return fail('一次最多删除 1000 项');
    const deleted = await deleteProducts(ids);
    return ok({ deleted });
  } catch (err) {
    return handleApiError(err);
  }
}
