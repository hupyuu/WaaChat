'use client';

import { useEffect, useState } from 'react';
import { withBase } from '@/lib/base-path';
import { useI18n } from '@/components/i18n-provider';
import { IconClose, IconShoppingBag } from '@/components/icons';
import { formatProductPrice, type RichProductCard } from '@/components/rich-message-card';
import type { ProductImageRatioOverride } from '@/lib/product-card';

interface DeskProduct {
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
}

export function DeskProductPicker({
  siteId,
  onSendProductCard,
  onSendQuickReplies,
  onClose,
}: {
  siteId: number;
  onSendProductCard: (card: RichProductCard, introText?: string) => Promise<void>;
  onSendQuickReplies: (introText: string, options: string[]) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<'catalog' | 'custom' | 'quick'>('catalog');
  const [products, setProducts] = useState<DeskProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [sending, setSending] = useState(false);

  // 临时商品卡片表单
  const [cTitle, setCTitle] = useState('');
  const [cPrice, setCPrice] = useState('');
  const [cOrigPrice, setCOrigPrice] = useState('');
  const [cCurrency, setCCurrency] = useState('CNY');
  const [cImage, setCImage] = useState('');
  const [cUrl, setCUrl] = useState('');
  const [cCta, setCCta] = useState('立即查看');

  // 快捷选项按钮表单
  const [qrIntro, setQrIntro] = useState('');
  const [qrOptions, setQrOptions] = useState('查看详情\n咨询尺码 / 规格\n申请优惠券');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void fetch(`/api/desk/products?siteId=${siteId}`)
      .then((r) => r.json())
      .then((j: { ok: boolean; data?: { products: DeskProduct[] } }) => {
        if (!cancelled && j.ok && j.data) setProducts(j.data.products);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [siteId]);

  const filtered = q.trim()
    ? products.filter(
        (p) =>
          p.title.toLowerCase().includes(q.toLowerCase()) ||
          p.sku.toLowerCase().includes(q.toLowerCase()),
      )
    : products;

  const sendCatalog = async (p: DeskProduct) => {
    if (sending) return;
    setSending(true);
    try {
      await onSendProductCard({
        id: p.id,
        sku: p.sku || undefined,
        title: p.title,
        description: p.description || undefined,
        price: String(p.price),
        originalPrice: p.originalPrice !== null ? String(p.originalPrice) : undefined,
        currency: p.currency,
        imageUrl: p.imageUrl || undefined,
        imageRatio: p.imageRatio || undefined,
        productUrl: p.productUrl || undefined,
        ctaLabel: p.ctaLabel || '立即查看',
      });
      onClose();
    } finally {
      setSending(false);
    }
  };

  const sendCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cTitle.trim() || sending) return;
    setSending(true);
    try {
      await onSendProductCard({
        title: cTitle.trim(),
        price: cPrice.trim() || '0',
        originalPrice: cOrigPrice.trim() || undefined,
        currency: cCurrency,
        imageUrl: cImage.trim() || undefined,
        productUrl: cUrl.trim() || undefined,
        ctaLabel: cCta.trim() || '立即查看',
      });
      onClose();
    } finally {
      setSending(false);
    }
  };

  const sendQuick = async (e: React.FormEvent) => {
    e.preventDefault();
    const opts = qrOptions
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 6);
    if (opts.length === 0 || sending) return;
    setSending(true);
    try {
      await onSendQuickReplies(qrIntro.trim() || t('请选择您想了解的内容：'), opts);
      onClose();
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="w-[360px] max-w-[92vw] rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden waa-fade-up"
      data-testid="desk-product-picker"
    >
      <div className="px-3.5 py-2.5 border-b border-slate-200/80 flex items-center justify-between bg-slate-50/70">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
          <IconShoppingBag size={14} className="text-blue-600" />
          <span>{t('发送电商商品卡片 / 快捷按钮')}</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
          aria-label={t('关闭')}
        >
          <IconClose size={14} />
        </button>
      </div>

      <div className="flex border-b border-slate-200/80 text-xs bg-white">
        {(
          [
            ['catalog', t('商品库 ({n})', { n: products.length })],
            ['custom', t('临时发卡')],
            ['quick', t('快捷选项')],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`flex-1 py-2 font-medium border-b-2 transition-colors ${
              tab === k ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'catalog' && (
        <div className="p-3 space-y-2.5">
          <input
            className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            placeholder={t('搜索商品名称或 SKU…')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <div className="max-h-60 overflow-y-auto space-y-2">
            {loading && <div className="text-xs text-slate-400 text-center py-6">{t('加载中…')}</div>}
            {!loading && filtered.length === 0 && (
              <div className="text-xs text-slate-400 text-center py-6">
                {t('暂无商品，可在管理后台「商品卡片库」添加，或切换到「临时发卡」。')}
              </div>
            )}
            {filtered.map((p) => (
              <div
                key={p.id}
                className="flex items-center gap-2.5 p-2 rounded-xl border border-slate-200/80 hover:border-blue-300 transition-colors"
              >
                {p.imageUrl ? (
                  <img
                    src={withBase(p.imageUrl)}
                    alt={p.title}
                    className="w-11 h-11 rounded-lg object-cover bg-slate-100 shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-lg bg-slate-100 flex items-center justify-center text-slate-400 shrink-0">
                    <IconShoppingBag size={18} />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-medium text-slate-800 truncate">{p.title}</div>
                  <div className="text-xs font-semibold text-rose-600">
                    {formatProductPrice(p.price, p.currency)}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => void sendCatalog(p)}
                  className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-medium shrink-0 disabled:opacity-50"
                  data-testid={`desk-send-product-${p.id}`}
                >
                  {t('发送')}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'custom' && (
        <form onSubmit={sendCustom} className="p-3 space-y-2 text-xs">
          <input
            className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5"
            placeholder={t('商品名称（必填）')}
            value={cTitle}
            onChange={(e) => setCTitle(e.target.value)}
            required
            data-testid="custom-card-title"
          />
          <div className="grid grid-cols-3 gap-1.5">
            <input
              type="number"
              step="0.01"
              className="border border-slate-200 rounded-lg px-2 py-1.5"
              placeholder={t('售价')}
              value={cPrice}
              onChange={(e) => setCPrice(e.target.value)}
              data-testid="custom-card-price"
            />
            <input
              type="number"
              step="0.01"
              className="border border-slate-200 rounded-lg px-2 py-1.5"
              placeholder={t('原价(选填)')}
              value={cOrigPrice}
              onChange={(e) => setCOrigPrice(e.target.value)}
            />
            <select
              className="border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
              value={cCurrency}
              onChange={(e) => setCCurrency(e.target.value)}
            >
              <option value="CNY">CNY ¥</option>
              <option value="USD">USD $</option>
              <option value="EUR">EUR €</option>
              <option value="HKD">HKD</option>
            </select>
          </div>
          <input
            className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5"
            placeholder={t('商品图片 URL（选填）')}
            value={cImage}
            onChange={(e) => setCImage(e.target.value)}
          />
          <input
            className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5"
            placeholder={t('商品链接 URL（选填）')}
            value={cUrl}
            onChange={(e) => setCUrl(e.target.value)}
            data-testid="custom-card-url"
          />
          <input
            className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5"
            placeholder={t('按钮文字，默认：立即查看')}
            value={cCta}
            onChange={(e) => setCCta(e.target.value)}
          />
          <button
            type="submit"
            disabled={sending || !cTitle.trim()}
            className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium disabled:opacity-50"
            data-testid="custom-card-submit"
          >
            {t('发送商品卡片')}
          </button>
        </form>
      )}

      {tab === 'quick' && (
        <form onSubmit={sendQuick} className="p-3 space-y-2 text-xs">
          <input
            className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5"
            placeholder={t('引导文案，例如：请问您想了解哪一项？')}
            value={qrIntro}
            onChange={(e) => setQrIntro(e.target.value)}
          />
          <textarea
            rows={4}
            className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5"
            placeholder={t('每行一个按钮（最多 6 个）')}
            value={qrOptions}
            onChange={(e) => setQrOptions(e.target.value)}
            data-testid="quick-replies-input"
          />
          <button
            type="submit"
            disabled={sending}
            className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium disabled:opacity-50"
            data-testid="quick-replies-submit"
          >
            {t('发送快捷选项按钮')}
          </button>
        </form>
      )}
    </div>
  );
}
