import { requireAdmin } from '@/lib/auth';
import { handleApiError, ok } from '@/lib/http';
import { createProduct, listProducts } from '@/lib/repos/products';

export async function GET(req: Request) {
  try {
    await requireAdmin();
    const sp = new URL(req.url).searchParams;
    const rawSiteId = sp.get('siteId');
    const siteId = rawSiteId ? Number(rawSiteId) : null;
    const products = await listProducts({ siteId: siteId && Number.isInteger(siteId) ? siteId : undefined });
    return ok({ products });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    await requireAdmin();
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
    };
    const product = await createProduct({
      siteId: body.siteId ? Number(body.siteId) : null,
      sku: body.sku,
      title: body.title || '',
      description: body.description,
      price: body.price,
      originalPrice: body.originalPrice,
      currency: body.currency,
      imageUrl: body.imageUrl,
      imageRatio: body.imageRatio,
      productUrl: body.productUrl,
      ctaLabel: body.ctaLabel,
      sortOrder: body.sortOrder,
    });
    return ok({ product }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
