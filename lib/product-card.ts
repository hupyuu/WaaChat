/**
 * 电商商品卡片显示尺寸 / 商品图片比例（客户端可安全 import，不依赖数据库）。
 * 站点级配置存在 widget_config_json；单商品比例存在 lc_products.image_ratio。
 */
export type ProductCardSize = 'auto' | 'small' | 'medium' | 'large' | 'custom';

export const PRODUCT_CARD_SIZE_PRESETS = {
  small: 160,
  medium: 200,
  large: 240,
} as const;

export const PRODUCT_CARD_AUTO_MAX_WIDTH = 340;
export const PRODUCT_CARD_CUSTOM_MIN = 160;
export const PRODUCT_CARD_CUSTOM_MAX = 440;
export const PRODUCT_CARD_CUSTOM_DEFAULT = 280;

export const DEFAULT_PRODUCT_CARD_SIZE: ProductCardSize = 'auto';
export const DEFAULT_PRODUCT_CARD_WIDTH = PRODUCT_CARD_CUSTOM_DEFAULT;

export function normalizeProductCardSize(raw: unknown): ProductCardSize {
  return raw === 'small' || raw === 'medium' || raw === 'large' || raw === 'custom' || raw === 'auto'
    ? raw
    : DEFAULT_PRODUCT_CARD_SIZE;
}

export function clampProductCardWidth(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_PRODUCT_CARD_WIDTH;
  return Math.min(PRODUCT_CARD_CUSTOM_MAX, Math.max(PRODUCT_CARD_CUSTOM_MIN, Math.round(n)));
}

/** auto 返回 null（交给调用方按容器宽度自适应）；其余返回固定像素宽。 */
export function resolveProductCardWidth(
  size?: ProductCardSize | string,
  customWidth?: number,
): number | null {
  const mode = normalizeProductCardSize(size);
  if (mode === 'auto') return null;
  if (mode === 'custom') return clampProductCardWidth(customWidth);
  return PRODUCT_CARD_SIZE_PRESETS[mode];
}

export type ProductImageRatio = 'auto' | '1:1' | '4:3' | '3:4' | '16:9';
/** 单商品比例：空串 = 跟随站点默认比例 */
export type ProductImageRatioOverride = ProductImageRatio | '';

export const PRODUCT_IMAGE_RATIO_VALUES: readonly ProductImageRatio[] = ['auto', '1:1', '4:3', '3:4', '16:9'];
export const DEFAULT_PRODUCT_IMAGE_RATIO: ProductImageRatio = 'auto';

/** 固定比例对应的 Tailwind aspect class；auto 不套固定框，直接按原图比例显示。 */
export const PRODUCT_IMAGE_ASPECT_CLASS: Record<Exclude<ProductImageRatio, 'auto'>, string> = {
  '1:1': 'aspect-square',
  '4:3': 'aspect-[4/3]',
  '3:4': 'aspect-[3/4]',
  '16:9': 'aspect-video',
};

export function normalizeProductImageRatio(raw: unknown): ProductImageRatio {
  return raw === '1:1' || raw === '4:3' || raw === '3:4' || raw === '16:9' || raw === 'auto'
    ? raw
    : DEFAULT_PRODUCT_IMAGE_RATIO;
}

export function normalizeProductImageRatioOverride(raw: unknown): ProductImageRatioOverride {
  if (raw === undefined || raw === null) return '';
  const s = String(raw).trim();
  if (!s) return '';
  return normalizeProductImageRatio(s);
}

/** 单商品覆盖优先；留空则回落到站点默认比例。 */
export function resolveProductImageRatio(override: unknown, siteDefault: unknown): ProductImageRatio {
  const productRatio = normalizeProductImageRatioOverride(override);
  return productRatio || normalizeProductImageRatio(siteDefault);
}
