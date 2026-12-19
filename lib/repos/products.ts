import { execute, query, queryOne } from '../db';
import {
  normalizeProductImageRatioOverride,
  type ProductImageRatioOverride,
} from '../product-card';

export interface ProductRecord {
  id: number;
  siteId: number | null;
  sku: string;
  title: string;
  description: string;
  price: number;
  originalPrice: number | null;
  currency: string;
  imageUrl: string;
  imageRatio: ProductImageRatioOverride;
  productUrl: string;
  ctaLabel: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface ProductRow {
  id: number;
  site_id: number | null;
  sku: string;
  title: string;
  description: string;
  price: string | number;
  original_price: string | number | null;
  currency: string;
  image_url: string;
  image_ratio: string | null;
  product_url: string;
  cta_label: string;
  sort_order: number;
  is_active: number;
  created_at: string;
  updated_at: string;
}

function mapRow(r: ProductRow): ProductRecord {
  return {
    id: r.id,
    siteId: r.site_id,
    sku: r.sku || '',
    title: r.title,
    description: r.description || '',
    price: Number(r.price) || 0,
    originalPrice: r.original_price !== null && r.original_price !== undefined ? Number(r.original_price) : null,
    currency: r.currency || 'CNY',
    imageUrl: r.image_url || '',
    imageRatio: normalizeProductImageRatioOverride(r.image_ratio),
    productUrl: r.product_url || '',
    ctaLabel: r.cta_label || '立即查看',
    sortOrder: Number(r.sort_order) || 0,
    isActive: Boolean(r.is_active),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function sanitizeProductUrl(raw?: string): string {
  const s = (raw || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s.slice(0, 512);
  if (s.startsWith('/') && !s.startsWith('//')) return s.slice(0, 512);
  return '';
}

export async function listProducts(opts?: { siteId?: number | null; activeOnly?: boolean }): Promise<ProductRecord[]> {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (opts?.activeOnly) {
    where.push('is_active = 1');
  }
  if (opts?.siteId) {
    where.push('(site_id IS NULL OR site_id = ?)');
    params.push(opts.siteId);
  }
  const sql = `SELECT * FROM lc_products ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY sort_order ASC, id DESC LIMIT 200`;
  const rows = await query<ProductRow>(sql, params);
  return rows.map(mapRow);
}

export async function getProductById(id: number): Promise<ProductRecord | null> {
  const row = await queryOne<ProductRow>('SELECT * FROM lc_products WHERE id = ? LIMIT 1', [id]);
  return row ? mapRow(row) : null;
}

export async function createProduct(input: {
  siteId?: number | null;
  sku?: string;
  title: string;
  description?: string;
  price?: number;
  originalPrice?: number | null;
  currency?: string;
  imageUrl?: string;
  imageRatio?: string | null;
  productUrl?: string;
  ctaLabel?: string;
  sortOrder?: number;
}): Promise<ProductRecord> {
  const title = (input.title || '').trim();
  if (!title) throw new Error('商品名称不能为空');
  const price = Number(input.price ?? 0);
  if (!Number.isFinite(price) || price < 0) throw new Error('商品价格格式不正确');
  const orig =
    input.originalPrice !== undefined && input.originalPrice !== null && String(input.originalPrice) !== ''
      ? Number(input.originalPrice)
      : null;
  if (orig !== null && (!Number.isFinite(orig) || orig < 0)) throw new Error('原价格式不正确');

  const res = await execute(
    `INSERT INTO lc_products
      (site_id, sku, title, description, price, original_price, currency, image_url, image_ratio, product_url, cta_label, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.siteId ?? null,
      (input.sku || '').trim().slice(0, 64),
      title.slice(0, 160),
      (input.description || '').trim().slice(0, 400),
      price,
      orig,
      (input.currency || 'CNY').trim().slice(0, 12) || 'CNY',
      sanitizeProductUrl(input.imageUrl),
      normalizeProductImageRatioOverride(input.imageRatio),
      sanitizeProductUrl(input.productUrl),
      (input.ctaLabel || '立即查看').trim().slice(0, 40) || '立即查看',
      Number(input.sortOrder ?? 0) || 0,
    ],
  );
  const created = await getProductById(res.insertId);
  if (!created) throw new Error('创建商品失败');
  return created;
}

export async function updateProduct(
  id: number,
  input: {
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
  },
): Promise<ProductRecord> {
  const cur = await getProductById(id);
  if (!cur) throw new Error('商品不存在');
  const sets: string[] = [];
  const params: (string | number | null)[] = [];

  if (input.siteId !== undefined) {
    sets.push('site_id = ?');
    params.push(input.siteId);
  }
  if (input.sku !== undefined) {
    sets.push('sku = ?');
    params.push(input.sku.trim().slice(0, 64));
  }
  if (input.title !== undefined) {
    const t = input.title.trim();
    if (!t) throw new Error('商品名称不能为空');
    sets.push('title = ?');
    params.push(t.slice(0, 160));
  }
  if (input.description !== undefined) {
    sets.push('description = ?');
    params.push(input.description.trim().slice(0, 400));
  }
  if (input.price !== undefined) {
    const p = Number(input.price);
    if (!Number.isFinite(p) || p < 0) throw new Error('商品价格格式不正确');
    sets.push('price = ?');
    params.push(p);
  }
  if (input.originalPrice !== undefined) {
    const op = input.originalPrice === null ? null : Number(input.originalPrice);
    if (op !== null && (!Number.isFinite(op) || op < 0)) throw new Error('原价格式不正确');
    sets.push('original_price = ?');
    params.push(op);
  }
  if (input.currency !== undefined) {
    sets.push('currency = ?');
    params.push((input.currency.trim() || 'CNY').slice(0, 12));
  }
  if (input.imageUrl !== undefined) {
    sets.push('image_url = ?');
    params.push(sanitizeProductUrl(input.imageUrl));
  }
  if (input.imageRatio !== undefined) {
    sets.push('image_ratio = ?');
    params.push(normalizeProductImageRatioOverride(input.imageRatio));
  }
  if (input.productUrl !== undefined) {
    sets.push('product_url = ?');
    params.push(sanitizeProductUrl(input.productUrl));
  }
  if (input.ctaLabel !== undefined) {
    sets.push('cta_label = ?');
    params.push((input.ctaLabel.trim() || '立即查看').slice(0, 40));
  }
  if (input.sortOrder !== undefined) {
    sets.push('sort_order = ?');
    params.push(Number(input.sortOrder) || 0);
  }
  if (input.isActive !== undefined) {
    sets.push('is_active = ?');
    params.push(input.isActive ? 1 : 0);
  }

  if (sets.length > 0) {
    params.push(id);
    await execute(`UPDATE lc_products SET ${sets.join(', ')} WHERE id = ?`, params);
  }
  const updated = await getProductById(id);
  if (!updated) throw new Error('商品不存在');
  return updated;
}

export async function deleteProduct(id: number): Promise<void> {
  await execute('DELETE FROM lc_products WHERE id = ?', [id]);
}

export async function deleteProducts(ids: number[]): Promise<number> {
  if (ids.length === 0) return 0;
  const placeholders = ids.map(() => '?').join(', ');
  const res = await execute(`DELETE FROM lc_products WHERE id IN (${placeholders})`, ids);
  return res.affectedRows;
}
