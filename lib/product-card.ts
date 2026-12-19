/**
 * 电商商品卡片显示尺寸（客户端可安全 import，不依赖数据库）。
 * 配置存在站点的 widget_config_json，无需数据库迁移。
 */
export type ProductCardSize = 'auto' | 'small' | 'medium' | 'large' | 'custom';

export const PRODUCT_CARD_SIZE_PRESETS = {
  small: 200,
  medium: 240,
  large: 300,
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
