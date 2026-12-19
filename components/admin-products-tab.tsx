'use client';

import { useCallback, useEffect, useState } from 'react';
import { withBase } from '@/lib/base-path';
import { useI18n } from '@/components/i18n-provider';
import { IconShoppingBag } from '@/components/icons';
import { AdminModal } from '@/components/admin-modal';
import { formatProductPrice } from '@/components/rich-message-card';
import {
  PRODUCT_IMAGE_ASPECT_CLASS,
  PRODUCT_IMAGE_RATIO_VALUES,
  type ProductImageRatio,
  type ProductImageRatioOverride,
} from '@/lib/product-card';

export interface AdminProductItem {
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
  isActive: boolean;
}

export function AdminProductsTab({
  sites,
  notify,
  onCountChange,
}: {
  sites: Array<{ id: number; name: string; siteKey: string; productCardImageRatio?: ProductImageRatio }>;
  notify: (msg: string) => void;
  onCountChange?: (n: number) => void;
}) {
  const { t, tApi } = useI18n();
  const [products, setProducts] = useState<AdminProductItem[]>([]);
  const [selectedProductIds, setSelectedProductIds] = useState<Set<number>>(new Set());
  const [siteId, setSiteId] = useState<string>('');
  const [sku, setSku] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [originalPrice, setOriginalPrice] = useState('');
  const [currency, setCurrency] = useState('CNY');
  const [imageUrl, setImageUrl] = useState('');
  const [imageRatio, setImageRatio] = useState<ProductImageRatioOverride>('');
  const [productUrl, setProductUrl] = useState('');
  const [ctaLabel, setCtaLabel] = useState('立即查看');
  const [uploading, setUploading] = useState(false);
  const [addOpen, setAddOpen] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch('/api/admin/products');
    const j = (await r.json()) as { ok: boolean; data?: { products: AdminProductItem[] } };
    if (j.ok && j.data) {
      setProducts(j.data.products);
      onCountChange?.(j.data.products.length);
    }
  }, [onCountChange]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const validIds = new Set(products.map((product) => product.id));
    setSelectedProductIds((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set([...prev].filter((id) => validIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [products]);

  const uploadImg = async (file: File) => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('kind', 'product');
      const r = await fetch('/api/admin/upload', { method: 'POST', body: fd });
      const j = (await r.json()) as { ok: boolean; data?: { url?: string }; error?: string };
      if (!j.ok || !j.data?.url) {
        notify(j.error ? tApi(j.error) : t('上传失败'));
        return;
      }
      setImageUrl(j.data.url);
      notify(t('商品图片已上传'));
    } finally {
      setUploading(false);
    }
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await fetch('/api/admin/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        siteId: siteId ? Number(siteId) : null,
        sku,
        title,
        description,
        price: Number(price || 0),
        originalPrice: originalPrice.trim() ? Number(originalPrice) : null,
        currency,
        imageUrl,
        imageRatio,
        productUrl,
        ctaLabel,
      }),
    });
    const j = (await r.json()) as { ok: boolean; error?: string };
    if (!j.ok) return notify(j.error ? tApi(j.error) : t('创建失败'));
    setSku('');
    setTitle('');
    setDescription('');
    setPrice('');
    setOriginalPrice('');
    setImageUrl('');
    setImageRatio('');
    setProductUrl('');
    setAddOpen(false);
    notify(t('商品卡片已添加'));
    void load();
  };

  const remove = async (p: AdminProductItem) => {
    if (!confirm(t('确定删除商品「{name}」？', { name: p.title }))) return;
    await fetch(`/api/admin/products/${p.id}`, { method: 'DELETE' });
    notify(t('商品已删除'));
    void load();
  };

  const toggleProductSelection = (id: number, checked: boolean) => {
    setSelectedProductIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const removeSelectedProducts = async () => {
    const ids = Array.from(selectedProductIds);
    if (ids.length === 0) return;
    if (!confirm(t('确定删除选中的 {n} 个商品？', { n: ids.length }))) return;
    let deleted = 0;
    try {
      const r = await fetch('/api/admin/products/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      const j = (await r.json()) as {
        ok: boolean;
        data?: { deleted: number };
        error?: string;
      };
      if (!j.ok || !j.data) {
        notify(j.error ? tApi(j.error) : t('批量删除失败'));
        return;
      }
      deleted = j.data.deleted;
    } catch {
      notify(t('批量删除失败'));
      return;
    }
    setSelectedProductIds(new Set());
    try {
      await load();
    } catch {
      // 删除已成功；列表刷新失败时保留成功提示，用户可手动刷新。
    }
    notify(t('已删除 {n} 个商品', { n: deleted }));
  };

  const allSelected = products.length > 0 && products.every((product) => selectedProductIds.has(product.id));
  const someSelected = products.some((product) => selectedProductIds.has(product.id));

  const updateImageRatio = async (p: AdminProductItem, next: ProductImageRatioOverride) => {
    const r = await fetch(`/api/admin/products/${p.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageRatio: next }),
    });
    const j = (await r.json()) as {
      ok: boolean;
      data?: { product: AdminProductItem };
      error?: string;
    };
    if (!j.ok || !j.data?.product) {
      notify(j.error ? tApi(j.error) : t('图片比例更新失败'));
      return;
    }
    setProducts((prev) => prev.map((item) => (item.id === p.id ? j.data!.product : item)));
    notify(t('图片比例已更新'));
  };

  const imageRatioOptions: Array<{ value: ProductImageRatioOverride; label: string }> = [
    { value: '', label: t('跟随站点设置') },
    ...PRODUCT_IMAGE_RATIO_VALUES.map((value) => ({
      value,
      label: value === 'auto' ? t('自适应（原图比例）') : value,
    })),
  ];

  return (
    <div className="space-y-4" data-testid="admin-products-tab">
      <div className="rounded-xl border border-blue-100 bg-blue-50/60 px-3.5 py-2.5 text-xs text-slate-600">
        {t('商品卡片大小和图片默认显示比例可在「接入站点 → 挂件外观」中统一调整；下方可为单个商品单独覆盖图片比例。')}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <input
            type="checkbox"
            className="h-3.5 w-3.5 accent-blue-600"
            checked={allSelected}
            onChange={(event) => {
              if (event.target.checked) {
                setSelectedProductIds(new Set(products.map((product) => product.id)));
              } else {
                setSelectedProductIds(new Set());
              }
            }}
            ref={(el) => {
              if (el) el.indeterminate = someSelected && !allSelected;
            }}
            disabled={products.length === 0}
            aria-label={t('全选商品')}
            data-testid="prod-select-all"
          />
          <h2 className="font-semibold text-slate-900 flex items-center gap-2">
            <IconShoppingBag size={16} className="text-blue-600" />
            <span>{t('商品卡片库 ({n})', { n: products.length })}</span>
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {selectedProductIds.size > 0 && (
            <span className="text-xs text-slate-500" data-testid="prod-selected-count">
              {t('已选 {n} 项', { n: selectedProductIds.size })}
            </span>
          )}
          <button
            type="button"
            onClick={() => void removeSelectedProducts()}
            disabled={selectedProductIds.size === 0}
            className="px-3.5 py-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed"
            data-testid="prod-bulk-delete"
          >
            {t('批量删除')}
          </button>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
            data-testid="open-product-modal"
          >
            + {t('添加商品')}
          </button>
        </div>
      </div>
      {addOpen && (
        <AdminModal
          title={t('新增电商商品卡片')}
          onClose={() => setAddOpen(false)}
          size="lg"
          testId="product-modal"
        >
          <form onSubmit={create} className="space-y-3 text-sm">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{t('适用站点')}</label>
              <select
                className="w-full border border-slate-200 rounded-lg px-2.5 py-2 text-xs bg-white"
                value={siteId}
                onChange={(e) => setSiteId(e.target.value)}
              >
                <option value="">{t('全部站点通用')}</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.siteKey})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{t('SKU 编码（选填）')}</label>
              <input
                className="w-full border border-slate-200 rounded-lg px-2.5 py-2 text-xs font-mono"
                placeholder="SKU-001"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                data-testid="prod-sku"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">{t('商品名称')}</label>
            <input
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
              placeholder={t('例如：旗舰降噪无线耳机 Pro')}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              data-testid="prod-title"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">{t('卖点简介（选填）')}</label>
            <input
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs"
              placeholder={t('例如：48h 续航 · 顺丰包邮 · 30 天无理由')}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{t('售价')}</label>
              <input
                type="number"
                step="0.01"
                min="0"
                className="w-full border border-slate-200 rounded-lg px-2.5 py-2 text-xs"
                placeholder="299.00"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                required
                data-testid="prod-price"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{t('原价（选填）')}</label>
              <input
                type="number"
                step="0.01"
                min="0"
                className="w-full border border-slate-200 rounded-lg px-2.5 py-2 text-xs"
                placeholder="399.00"
                value={originalPrice}
                onChange={(e) => setOriginalPrice(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{t('币种')}</label>
              <select
                className="w-full border border-slate-200 rounded-lg px-2.5 py-2 text-xs bg-white"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
              >
                <option value="CNY">CNY ¥</option>
                <option value="USD">USD $</option>
                <option value="EUR">EUR €</option>
                <option value="GBP">GBP £</option>
                <option value="HKD">HKD</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">{t('商品图片 URL 或上传')}</label>
            <div className="flex gap-2">
              <input
                className="flex-1 border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono"
                placeholder="https://… 或点击右侧上传"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
              />
              <label className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700 cursor-pointer shrink-0">
                {uploading ? t('上传中…') : t('上传图片')}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void uploadImg(f);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">{t('图片显示比例')}</label>
            <select
              className="w-full border border-slate-200 rounded-lg px-2.5 py-2 text-xs bg-white"
              value={imageRatio}
              onChange={(e) => setImageRatio(e.target.value as ProductImageRatioOverride)}
              data-testid="prod-image-ratio"
            >
              {imageRatioOptions.map((option) => (
                <option key={option.value || 'inherit'} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-400 mt-1">
              {t('跟随站点设置时使用挂件外观里的默认比例。')}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1">{t('商品购买 / 详情链接')}</label>
              <input
                className="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono"
                placeholder="https://store.example.com/p/123"
                value={productUrl}
                onChange={(e) => setProductUrl(e.target.value)}
                data-testid="prod-url"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{t('按钮文案')}</label>
              <input
                className="w-full border border-slate-200 rounded-lg px-2.5 py-2 text-xs"
                value={ctaLabel}
                onChange={(e) => setCtaLabel(e.target.value)}
              />
            </div>
          </div>

          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-medium text-sm"
            data-testid="prod-submit"
          >
            {t('添加到商品卡片库')}
          </button>
          </form>
        </AdminModal>
      )}

      <div className="space-y-3">
        {products.length === 0 && (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-400">
            {t('暂无商品卡片，添加后客服可在工作台一键发送给访客')}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
          {products.map((p) => {
            const siteObj = p.siteId ? sites.find((s) => s.id === p.siteId) : null;
            const effectiveImageRatio = p.imageRatio || siteObj?.productCardImageRatio || 'auto';
            return (
              <div
                key={p.id}
                className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs flex flex-col"
                data-testid={`prod-card-${p.id}`}
              >
                {p.imageUrl &&
                  (effectiveImageRatio === 'auto' ? (
                    <div
                      className="w-full bg-slate-100 overflow-hidden"
                      data-product-image-ratio="auto"
                      data-testid={`prod-image-${p.id}`}
                    >
                      <img
                        src={withBase(p.imageUrl)}
                        alt={p.title}
                        className="block w-full h-auto max-h-56 object-contain"
                        loading="lazy"
                      />
                    </div>
                  ) : (
                    <div
                      className={`w-full ${PRODUCT_IMAGE_ASPECT_CLASS[effectiveImageRatio]} bg-slate-100 overflow-hidden`}
                      data-product-image-ratio={effectiveImageRatio}
                      data-testid={`prod-image-${p.id}`}
                    >
                      <img
                        src={withBase(p.imageUrl)}
                        alt={p.title}
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                    </div>
                  ))}
                <div className="p-3.5 flex-1 flex flex-col justify-between gap-2">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-2">
                        <input
                          type="checkbox"
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-blue-600"
                          checked={selectedProductIds.has(p.id)}
                          onChange={(event) => toggleProductSelection(p.id, event.target.checked)}
                          aria-label={t('选择商品「{name}」', { name: p.title })}
                          data-testid={`prod-select-${p.id}`}
                        />
                        <div className="font-semibold text-sm text-slate-900 line-clamp-2">{p.title}</div>
                      </div>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 shrink-0">
                        {siteObj ? siteObj.name : t('通用')}
                      </span>
                    </div>
                    {p.description && <div className="text-xs text-slate-500 mt-1 line-clamp-2">{p.description}</div>}
                    <div className="flex items-baseline gap-2 mt-2">
                      <span className="text-base font-bold text-rose-600">
                        {formatProductPrice(p.price, p.currency)}
                      </span>
                      {p.originalPrice !== null && (
                        <span className="text-xs text-slate-400 line-through">
                          {formatProductPrice(p.originalPrice, p.currency)}
                        </span>
                      )}
                      {p.sku && <span className="ml-auto text-[11px] font-mono text-slate-400">{p.sku}</span>}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px]">
                    <span className="text-slate-500 shrink-0">{t('图片显示比例')}</span>
                    <select
                      className="min-w-0 flex-1 max-w-[150px] border border-slate-200 rounded-lg px-2 py-1 bg-white"
                      value={p.imageRatio}
                      onChange={(e) =>
                        void updateImageRatio(p, e.target.value as ProductImageRatioOverride)
                      }
                      data-testid={`prod-image-ratio-${p.id}`}
                    >
                      {imageRatioOptions.map((option) => (
                        <option key={option.value || 'inherit'} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                    {p.productUrl ? (
                      <a
                        href={withBase(p.productUrl)}
                        target="_blank"
                        rel="noreferrer"
                        className="text-blue-600 hover:underline truncate max-w-[180px]"
                      >
                        {p.ctaLabel || t('立即查看')} ↗
                      </a>
                    ) : (
                      <span className="text-slate-400">{t('未设链接')}</span>
                    )}
                    <button
                      type="button"
                      onClick={() => void remove(p)}
                      className="text-rose-600 hover:underline"
                    >
                      {t('删除')}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
