'use client';

import { withBase } from '@/lib/base-path';
import { IconExternalLink } from '@/components/icons';
import {
  PRODUCT_CARD_AUTO_MAX_WIDTH,
  PRODUCT_IMAGE_ASPECT_CLASS,
  resolveProductCardWidth,
  resolveProductImageRatio,
  type ProductCardSize,
  type ProductImageRatio,
} from '@/lib/product-card';

export interface RichProductCard {
  id?: number;
  sku?: string;
  title: string;
  description?: string;
  price: string;
  originalPrice?: string;
  currency?: string;
  imageUrl?: string;
  imageRatio?: ProductImageRatio;
  productUrl?: string;
  ctaLabel?: string;
}

const CURRENCY_SYMBOL: Record<string, string> = {
  CNY: '¥',
  RMB: '¥',
  USD: '$',
  EUR: '€',
  GBP: '£',
  JPY: '¥',
  HKD: 'HK$',
};

export function formatProductPrice(price: string | number, currency = 'CNY'): string {
  const sym = CURRENCY_SYMBOL[currency.toUpperCase()] ?? `${currency} `;
  const n = Number(price);
  if (Number.isFinite(n)) return `${sym}${n.toFixed(2).replace(/\.00$/, '')}`;
  return `${sym}${price}`;
}

export function ProductCardView({
  card,
  primaryColor = '#2563eb',
  size = 'auto',
  customWidth,
  autoWidth,
  explicitWidth,
  defaultImageRatio,
  preview = false,
}: {
  card: RichProductCard;
  primaryColor?: string;
  /** auto = 按聊天窗可用宽度自适应；small/medium/large/custom = 固定宽度 */
  size?: ProductCardSize;
  /** custom 模式的宽度（px） */
  customWidth?: number;
  /** auto 模式下的 CSS width 表达式（由聊天窗 / 工作台按各自限宽计算） */
  autoWidth?: string;
  /** 后台预览用：直接指定像素宽度，忽略 size */
  explicitWidth?: number;
  /** 站点默认图片比例；卡片自带比例优先（单商品覆盖） */
  defaultImageRatio?: ProductImageRatio;
  /** 仅用于后台预览：按钮渲染为不可点击的样式 */
  preview?: boolean;
}) {
  const fixedWidth = resolveProductCardWidth(size, customWidth);
  const width = explicitWidth ?? fixedWidth ?? autoWidth ?? `min(80vw, ${PRODUCT_CARD_AUTO_MAX_WIDTH}px)`;
  const imageRatio = resolveProductImageRatio(card.imageRatio, defaultImageRatio);
  return (
    <div
      className="max-w-full rounded-xl bg-white border border-slate-200/90 overflow-hidden shadow-xs text-slate-800 mt-1"
      style={{ width, maxWidth: '100%' }}
      data-testid="product-card"
      data-product-card-size={size}
    >
      {card.imageUrl &&
        (imageRatio === 'auto' ? (
          <div className="w-full bg-slate-100 overflow-hidden" data-product-image-ratio="auto">
            <img
              src={withBase(card.imageUrl)}
              alt={card.title}
              className="block w-full h-auto max-h-[420px] object-contain"
              loading="lazy"
            />
          </div>
        ) : (
          <div
            className={`w-full ${PRODUCT_IMAGE_ASPECT_CLASS[imageRatio]} bg-slate-100 overflow-hidden`}
            data-product-image-ratio={imageRatio}
          >
            <img
              src={withBase(card.imageUrl)}
              alt={card.title}
              className="w-full h-full object-cover"
              loading="lazy"
            />
          </div>
        ))}
      <div className="p-2.5 space-y-1.5">
        <div className="text-xs font-semibold text-slate-900 leading-snug line-clamp-2">{card.title}</div>
        {card.description && (
          <div className="text-[11px] text-slate-500 leading-snug line-clamp-2">{card.description}</div>
        )}
        <div className="flex items-baseline gap-1.5 pt-0.5">
          <span className="text-sm font-bold text-rose-600">
            {formatProductPrice(card.price, card.currency || 'CNY')}
          </span>
          {card.originalPrice && (
            <span className="text-[11px] text-slate-400 line-through">
              {formatProductPrice(card.originalPrice, card.currency || 'CNY')}
            </span>
          )}
          {card.sku && <span className="ml-auto text-[10px] font-mono text-slate-400">{card.sku}</span>}
        </div>
        {card.productUrl && (
          preview ? (
            <div
              className="mt-1.5 w-full py-1.5 px-3 rounded-lg text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
              style={{ backgroundColor: primaryColor }}
            >
              <span>{card.ctaLabel || '立即查看'}</span>
              <IconExternalLink size={12} />
            </div>
          ) : (
            <a
              href={withBase(card.productUrl)}
              target="_blank"
              rel="noreferrer"
              className="mt-1.5 w-full py-1.5 px-3 rounded-lg text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:opacity-95 transition-opacity"
              style={{ backgroundColor: primaryColor }}
            >
              <span>{card.ctaLabel || '立即查看'}</span>
              <IconExternalLink size={12} />
            </a>
          )
        )}
      </div>
    </div>
  );
}

export function QuickRepliesView({
  options,
  onPick,
  primaryColor = '#2563eb',
}: {
  options: string[];
  onPick?: (text: string) => void;
  primaryColor?: string;
}) {
  if (!options || options.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5 mt-2" data-testid="rich-quick-replies">
      {options.map((opt, idx) =>
        onPick ? (
          <button
            key={idx}
            type="button"
            onClick={() => onPick(opt)}
            className="text-xs px-2.5 py-1 rounded-full bg-white border font-medium hover:opacity-90 transition-opacity shadow-2xs"
            style={{ borderColor: `${primaryColor}66`, color: primaryColor }}
            data-testid="rich-quick-reply"
          >
            {opt}
          </button>
        ) : (
          <span
            key={idx}
            className="text-[11px] px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200/80"
          >
            {opt}
          </span>
        ),
      )}
    </div>
  );
}
