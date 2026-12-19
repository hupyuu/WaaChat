import { requireAdmin } from '@/lib/auth';
import { handleApiError, ok, parseIntId } from '@/lib/http';
import { deleteProduct, updateProduct } from '@/lib/repos/products';

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
    const id = parseIntId((await ctx.params).id);
    const body = (await req.json()) as {
      siteId?: number | null;
      sku?: string;
      title?: string;
      description?: string;
      price?: number;
      originalPrice?: number | null;
      currency?: string;
      imageUrl?: string;
      imageRatio?: string | null;
      productUrl?: string;
      ctaLabel?: string;
      sortOrder?: number;
      isActive?: boolean;
    };
    const product = await updateProduct(id, body);
    return ok({ product });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
    const id = parseIntId((await ctx.params).id);
    await deleteProduct(id);
    return ok({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
