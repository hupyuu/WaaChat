'use client';

import { useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import {
  MAX_AVATAR_DISPLAY_SIZE,
  MIN_AVATAR_DISPLAY_SIZE,
  normalizeAvatarSize,
  resolveAvatarSize,
} from '@/lib/avatars';
import { IconChat, IconPalette } from '@/components/icons';
import { ProductCardView } from '@/components/rich-message-card';
import {
  DEFAULT_PRODUCT_CARD_WIDTH,
  PRODUCT_CARD_AUTO_MAX_WIDTH,
  PRODUCT_CARD_SIZE_PRESETS,
  PRODUCT_IMAGE_RATIO_VALUES,
  clampProductCardWidth,
  resolveProductCardWidth,
  type ProductCardSize,
  type ProductImageRatio,
} from '@/lib/product-card';

export interface SiteWidgetConfig {
  primaryColor: string;
  position: 'right' | 'left';
  title: string;
  subtitle: string;
  welcomeMessage: string;
  offlineMessage?: string;
  ticketPrefix: string;
  launcherStyle?: 'circle' | 'pill';
  launcherText?: string;
  launcherSize?: 'small' | 'medium' | 'large';
  eyeCatcherEnabled?: boolean;
  eyeCatcherText?: string;
  headerStyle?: 'gradient' | 'solid';
  showAgentAvatars?: boolean;
  agentAvatarSize?: number;
  brandPoweredBy?: boolean;
  displayRules?: { mode: 'all' | 'include' | 'exclude'; patterns: string[] };
  botEnabled?: boolean;
  botName?: string;
  botFallback?: string;
  botAvatarUrl?: string;
  botAvatarSize?: number;
  productCardSize?: ProductCardSize;
  productCardWidth?: number;
  productCardImageRatio?: ProductImageRatio;
}

const COLOR_PRESETS = ['#2563eb', '#4f46e5', '#059669', '#0f172a', '#e11d48', '#d97706'];

const SAMPLE_PRODUCT_IMAGE =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#e2e8f0"/><circle cx="160" cy="78" r="30" fill="#fff" opacity=".75"/><text x="160" y="145" font-family="Arial,sans-serif" font-size="18" text-anchor="middle" fill="#64748b">PRODUCT</text></svg>',
  );

export function WidgetAppearanceEditor({
  site,
  notify,
  onSaved,
  defaultOpen = false,
}: {
  site: { id: number; siteKey: string; widgetConfig: SiteWidgetConfig };
  notify: (msg: string) => void;
  onSaved: () => void;
  defaultOpen?: boolean;
}) {
  const { t, tApi } = useI18n();
  const [open, setOpen] = useState(defaultOpen);
  const [saving, setSaving] = useState(false);
  const [displayMode, setDisplayMode] = useState<'all' | 'include' | 'exclude'>(
    site.widgetConfig.displayRules?.mode || 'all',
  );
  const [displayPatternsText, setDisplayPatternsText] = useState(
    (site.widgetConfig.displayRules?.patterns || []).join('\n'),
  );
  const [cfg, setCfg] = useState<SiteWidgetConfig>(() => ({
    ...site.widgetConfig,
    launcherStyle: site.widgetConfig.launcherStyle || 'circle',
    launcherText: site.widgetConfig.launcherText || '在线咨询',
    launcherSize: site.widgetConfig.launcherSize || 'medium',
    eyeCatcherEnabled: Boolean(site.widgetConfig.eyeCatcherEnabled),
    eyeCatcherText: site.widgetConfig.eyeCatcherText || '有任何商品或订单问题？随时问我 👋',
    headerStyle: site.widgetConfig.headerStyle || 'gradient',
    showAgentAvatars: site.widgetConfig.showAgentAvatars !== false,
    brandPoweredBy: site.widgetConfig.brandPoweredBy !== false,
    productCardSize: site.widgetConfig.productCardSize || 'auto',
    productCardWidth: site.widgetConfig.productCardWidth || DEFAULT_PRODUCT_CARD_WIDTH,
    productCardImageRatio: site.widgetConfig.productCardImageRatio || 'auto',
  }));

  const save = async () => {
    setSaving(true);
    try {
      const displayRules = {
        mode: displayMode,
        patterns: displayPatternsText
          .split(/[\n,]/)
          .map((s) => s.trim())
          .filter(Boolean),
      };
      const productCardWidth = clampProductCardWidth(cfg.productCardWidth);
      setCfg((prev) => ({ ...prev, productCardWidth }));
      const res = await fetch(`/api/admin/sites/${site.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          widgetConfig: {
            ...cfg,
            agentAvatarSize: normalizeAvatarSize(cfg.agentAvatarSize) ?? 0,
            productCardWidth,
            productCardSize: cfg.productCardSize || 'auto',
            productCardImageRatio: cfg.productCardImageRatio || 'auto',
            displayRules,
          },
        }),
      });
      const j = (await res.json()) as { ok: boolean; error?: string };
      if (!j.ok) {
        notify(j.error ? tApi(j.error) : t('保存挂件外观失败'));
        return;
      }
      notify(t('挂件外观已保存'));
      onSaved();
    } finally {
      setSaving(false);
    }
  };

  const headerBg =
    cfg.headerStyle === 'solid'
      ? { backgroundColor: cfg.primaryColor }
      : { background: `linear-gradient(135deg, ${cfg.primaryColor} 0%, ${cfg.primaryColor}d9 100%)` };

  const imageRatioOptions = PRODUCT_IMAGE_RATIO_VALUES.map((value) => ({
    value,
    label: value === 'auto' ? t('自适应（原图比例）') : value,
  }));

  const previewAgentAvatarSize = Math.max(
    12,
    Math.round(resolveAvatarSize(cfg.agentAvatarSize, 30) * 0.8),
  );
  // 预览按实际尺寸的 2/3 缩放（34/44/54px → 23/29/36px）
  const previewLauncherSize = cfg.launcherSize === 'large' ? 36 : cfg.launcherSize === 'small' ? 23 : 29;
  const previewLauncherIcon = cfg.launcherSize === 'large' ? 16 : cfg.launcherSize === 'small' ? 11 : 13;
  const previewLauncherFont = cfg.launcherSize === 'large' ? 12 : cfg.launcherSize === 'small' ? 10 : 11;
  // 商品卡片预览按实际宽度的 ~0.58 缩小，方便在迷你聊天窗里对比不同大小
  const resolvedProductCardWidth =
    resolveProductCardWidth(cfg.productCardSize, cfg.productCardWidth) ?? PRODUCT_CARD_AUTO_MAX_WIDTH;
  const previewProductCardWidth = Math.max(96, Math.min(220, Math.round(resolvedProductCardWidth * 0.58)));

  return (
    <div
      className="border border-slate-200/90 rounded-xl p-3 bg-slate-50/60"
      data-testid={`widget-appearance-${site.siteKey}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <IconPalette size={15} className="text-blue-600" />
          <span className="text-xs font-medium text-slate-800">{t('挂件外观与实时预览')}</span>
          <span className="text-[11px] text-slate-400">
            {cfg.launcherStyle === 'pill' ? t('胶囊按钮') : t('圆形按钮')}
            {cfg.eyeCatcherEnabled ? ` · ${t('已开引导条')}` : ''}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="text-xs px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
          data-testid={`wa-toggle-${site.siteKey}`}
        >
          {open ? t('收起') : t('自定义外观')}
        </button>
      </div>

      {open && (
        <div className="mt-3 pt-3 border-t border-slate-200/80 grid grid-cols-1 md:grid-cols-12 gap-4">
          {/* 左侧配置项 */}
          <div className="md:col-span-7 space-y-2.5 text-xs">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">{t('品牌主题色')}</label>
              <div className="flex items-center gap-2 flex-wrap">
                {COLOR_PRESETS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCfg((p) => ({ ...p, primaryColor: c }))}
                    className={`w-6 h-6 rounded-full border-2 transition-transform ${
                      cfg.primaryColor.toLowerCase() === c ? 'scale-110 border-slate-900' : 'border-white shadow-xs'
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label={c}
                  />
                ))}
                <input
                  type="color"
                  value={cfg.primaryColor}
                  onChange={(e) => setCfg((p) => ({ ...p, primaryColor: e.target.value }))}
                  className="w-7 h-7 rounded-lg border border-slate-200 bg-white p-0.5 cursor-pointer"
                  data-testid={`wa-color-${site.siteKey}`}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">{t('聊天窗标题')}</label>
                <input
                  className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
                  value={cfg.title}
                  onChange={(e) => setCfg((p) => ({ ...p, title: e.target.value }))}
                  data-testid={`wa-title-${site.siteKey}`}
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">{t('副标题')}</label>
                <input
                  className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
                  value={cfg.subtitle}
                  onChange={(e) => setCfg((p) => ({ ...p, subtitle: e.target.value }))}
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-slate-500 mb-1">{t('欢迎语')}</label>
              <input
                className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
                value={cfg.welcomeMessage}
                onChange={(e) => setCfg((p) => ({ ...p, welcomeMessage: e.target.value }))}
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">{t('按钮样式')}</label>
                <select
                  className="w-full border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
                  value={cfg.launcherStyle}
                  onChange={(e) => setCfg((p) => ({ ...p, launcherStyle: e.target.value as 'circle' | 'pill' }))}
                  data-testid={`wa-launcher-${site.siteKey}`}
                >
                  <option value="circle">{t('圆形图标')}</option>
                  <option value="pill">{t('胶囊文字')}</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">{t('悬浮位置')}</label>
                <select
                  className="w-full border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
                  value={cfg.position}
                  onChange={(e) => setCfg((p) => ({ ...p, position: e.target.value as 'right' | 'left' }))}
                >
                  <option value="right">{t('右下角')}</option>
                  <option value="left">{t('左下角')}</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">{t('顶部风格')}</label>
                <select
                  className="w-full border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
                  value={cfg.headerStyle}
                  onChange={(e) => setCfg((p) => ({ ...p, headerStyle: e.target.value as 'gradient' | 'solid' }))}
                >
                  <option value="gradient">{t('品牌渐变')}</option>
                  <option value="solid">{t('简洁纯色')}</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">{t('悬浮图标大小')}</label>
                <select
                  className="w-full border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
                  value={cfg.launcherSize}
                  onChange={(e) =>
                    setCfg((p) => ({ ...p, launcherSize: e.target.value as 'small' | 'medium' | 'large' }))
                  }
                  data-testid={`wa-launcher-size-${site.siteKey}`}
                >
                  <option value="small">{t('小号')} (34px)</option>
                  <option value="medium">{t('标准')} (44px)</option>
                  <option value="large">{t('大号')} (54px)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">{t('商品卡片大小')}</label>
                <select
                  className="w-full border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
                  value={cfg.productCardSize || 'auto'}
                  onChange={(e) =>
                    setCfg((p) => ({ ...p, productCardSize: e.target.value as ProductCardSize }))
                  }
                  data-testid={`wa-product-card-size-${site.siteKey}`}
                >
                  <option value="auto">{t('自适应')}</option>
                  <option value="small">{t('小号')} ({PRODUCT_CARD_SIZE_PRESETS.small}px)</option>
                  <option value="medium">{t('中号')} ({PRODUCT_CARD_SIZE_PRESETS.medium}px)</option>
                  <option value="large">{t('大号')} ({PRODUCT_CARD_SIZE_PRESETS.large}px)</option>
                  <option value="custom">{t('自定义')}</option>
                </select>
              </div>
            </div>

            {cfg.productCardSize === 'custom' && (
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">{t('自定义宽度（px）')}</label>
                <input
                  type="number"
                  min={160}
                  max={440}
                  step={10}
                  className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
                  value={cfg.productCardWidth ?? DEFAULT_PRODUCT_CARD_WIDTH}
                  onChange={(e) =>
                    setCfg((p) => ({ ...p, productCardWidth: Number(e.target.value) || 0 }))
                  }
                  onBlur={(e) =>
                    setCfg((p) => ({ ...p, productCardWidth: clampProductCardWidth(e.target.value) }))
                  }
                  data-testid={`wa-product-card-width-${site.siteKey}`}
                />
              </div>
            )}
            <p className="text-[10px] text-slate-400 -mt-1">
              {t('自适应会随聊天窗宽度缩放；固定尺寸过宽时会自动收缩。')}
            </p>

            <div>
              <label className="block text-[11px] text-slate-500 mb-1">{t('商品图片比例')}</label>
              <select
                className="w-full border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
                value={cfg.productCardImageRatio || 'auto'}
                onChange={(e) =>
                  setCfg((p) => ({ ...p, productCardImageRatio: e.target.value as ProductImageRatio }))
                }
                data-testid={`wa-product-image-ratio-${site.siteKey}`}
              >
                {imageRatioOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <p className="text-[10px] text-slate-400 mt-1">
                {t('自适应按原图比例完整显示；固定比例会裁剪填充。')}
              </p>
            </div>

            {cfg.launcherStyle === 'pill' && (
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">{t('胶囊按钮文字')}</label>
                <input
                  className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
                  maxLength={24}
                  value={cfg.launcherText || ''}
                  onChange={(e) => setCfg((p) => ({ ...p, launcherText: e.target.value }))}
                  data-testid={`wa-launcher-text-${site.siteKey}`}
                />
              </div>
            )}

            <div className="space-y-1.5 pt-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(cfg.eyeCatcherEnabled)}
                  onChange={(e) => setCfg((p) => ({ ...p, eyeCatcherEnabled: e.target.checked }))}
                  data-testid={`wa-eyecatcher-enabled-${site.siteKey}`}
                />
                <span className="text-slate-700">{t('开启悬浮引导条（Eye-catcher）')}</span>
              </label>
              {cfg.eyeCatcherEnabled && (
                <input
                  className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
                  maxLength={120}
                  value={cfg.eyeCatcherText || ''}
                  onChange={(e) => setCfg((p) => ({ ...p, eyeCatcherText: e.target.value }))}
                  placeholder={t('例如：有任何商品或订单问题？随时问我 👋')}
                  data-testid={`wa-eyecatcher-text-${site.siteKey}`}
                />
              )}
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cfg.showAgentAvatars !== false}
                    onChange={(e) => setCfg((p) => ({ ...p, showAgentAvatars: e.target.checked }))}
                  />
                  <span className="text-slate-600">{t('顶部展示在线客服头像')}</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cfg.brandPoweredBy !== false}
                    onChange={(e) => setCfg((p) => ({ ...p, brandPoweredBy: e.target.checked }))}
                  />
                  <span className="text-slate-600">{t('显示 Powered by WaaChat')}</span>
                </label>
              </div>
              <div className="pt-1">
                <label className="block text-[11px] text-slate-500 mb-1">
                  {t('客服头像大小（px）')}
                </label>
                <input
                  type="number"
                  min={MIN_AVATAR_DISPLAY_SIZE}
                  max={MAX_AVATAR_DISPLAY_SIZE}
                  step={1}
                  className="w-28 border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
                  placeholder={t('默认')}
                  value={cfg.agentAvatarSize ?? ''}
                  onChange={(e) =>
                    setCfg((p) => ({
                      ...p,
                      agentAvatarSize: e.target.value === '' ? undefined : Number(e.target.value),
                    }))
                  }
                  onBlur={(e) =>
                    setCfg((p) => ({ ...p, agentAvatarSize: normalizeAvatarSize(e.target.value) }))
                  }
                  data-testid={`wa-agent-avatar-size-${site.siteKey}`}
                />
                <p className="text-[10px] text-slate-400 mt-1">
                  {t('留空使用默认尺寸（聊天 26px、顶部 30px、工作台 30px）。')}
                </p>
              </div>
            </div>

            <div className="pt-1 border-t border-slate-200/80 space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-slate-500">{t('显示页面')}</span>
                <select
                  className="border border-slate-200 rounded-lg px-2 py-1 bg-white"
                  value={displayMode}
                  onChange={(e) => setDisplayMode(e.target.value as 'all' | 'include' | 'exclude')}
                  data-testid={`wa-display-mode-${site.siteKey}`}
                >
                  <option value="all">{t('所有页面')}</option>
                  <option value="include">{t('仅以下页面')}</option>
                  <option value="exclude">{t('除以下页面之外')}</option>
                </select>
              </div>
              {displayMode !== 'all' && (
                <>
                  <label className="block text-[11px] text-slate-500">
                    {t('页面匹配（多个用换行或逗号分隔，* 匹配任意字符）')}
                  </label>
                  <textarea
                    rows={2}
                    className="w-full border border-slate-200 rounded-lg px-2 py-1.5 bg-white font-mono text-[11px]"
                    placeholder={'/pricing\n/products/*'}
                    value={displayPatternsText}
                    onChange={(e) => setDisplayPatternsText(e.target.value)}
                    data-testid={`wa-display-patterns-${site.siteKey}`}
                  />
                </>
              )}
              <p className="text-[10px] text-slate-400">
                {t('只控制悬浮入口；已打开的聊天窗口不受影响。')}
              </p>
            </div>

            <div className="pt-1">
              <button
                type="button"
                disabled={saving}
                onClick={() => void save()}
                className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium disabled:opacity-50"
                data-testid={`wa-save-${site.siteKey}`}
              >
                {saving ? t('保存中…') : t('保存挂件外观')}
              </button>
            </div>
          </div>

          {/* 右侧实时预览 */}
          <div className="md:col-span-5 flex flex-col justify-between rounded-xl bg-gradient-to-br from-slate-100 to-slate-200/70 p-3 border border-slate-200/80">
            <div className="text-[10px] font-medium text-slate-400 uppercase tracking-wider mb-2">
              {t('实时预览')}
            </div>
            {/* 迷你聊天窗 */}
            <div className="rounded-2xl bg-white shadow-md border border-slate-200/80 overflow-hidden mb-3">
              <div className="px-3 py-2.5 text-white flex items-center gap-2" style={headerBg}>
                {cfg.showAgentAvatars !== false && (
                  <div className="flex -space-x-1.5 shrink-0">
                    <span
                      className="rounded-full bg-white/30 ring-2 ring-white/80 flex items-center justify-center font-semibold"
                      style={{
                        width: previewAgentAvatarSize,
                        height: previewAgentAvatarSize,
                        fontSize: Math.max(8, Math.round(previewAgentAvatarSize * 0.42)),
                      }}
                    >
                      A
                    </span>
                    <span
                      className="rounded-full bg-white/25 ring-2 ring-white/80 flex items-center justify-center font-semibold"
                      style={{
                        width: previewAgentAvatarSize,
                        height: previewAgentAvatarSize,
                        fontSize: Math.max(8, Math.round(previewAgentAvatarSize * 0.42)),
                      }}
                    >
                      B
                    </span>
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">{cfg.title || t('在线客服')}</div>
                  <div className="text-[10px] text-white/85 flex items-center gap-1 truncate">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-300" />
                    <span className="truncate">{cfg.subtitle || t('通常在几分钟内回复')}</span>
                  </div>
                </div>
              </div>
              <div className="p-2.5 bg-slate-50 space-y-2">
                <div className="inline-block max-w-[90%] rounded-xl rounded-tl-xs bg-white border border-slate-200/80 px-2.5 py-1.5 text-[11px] text-slate-700 shadow-2xs">
                  {cfg.welcomeMessage || t('您好！请问有什么可以帮您？')}
                </div>
                <div className="pt-1" data-testid={`wa-preview-product-card-${site.siteKey}`}>
                  <div className="text-[9px] text-slate-400 mb-1">{t('商品卡片预览')}</div>
                  <ProductCardView
                    card={{
                      title: t('示例商品'),
                      price: '99',
                      originalPrice: '129',
                      currency: 'CNY',
                      imageUrl: SAMPLE_PRODUCT_IMAGE,
                      productUrl: '#',
                      ctaLabel: t('立即查看'),
                    }}
                    primaryColor={cfg.primaryColor}
                    explicitWidth={previewProductCardWidth}
                    defaultImageRatio={cfg.productCardImageRatio || 'auto'}
                    preview
                  />
                </div>
                {cfg.brandPoweredBy !== false && (
                  <div className="text-center text-[9px] text-slate-400 pt-1">Powered by WaaChat</div>
                )}
              </div>
            </div>

            {/* 底部悬浮区预览 */}
            <div className={`flex flex-col ${cfg.position === 'left' ? 'items-start' : 'items-end'} gap-1.5`}>
              {cfg.eyeCatcherEnabled && cfg.eyeCatcherText && (
                <div className="bg-white rounded-xl px-2.5 py-1.5 text-[11px] text-slate-700 shadow-sm border border-slate-200/80 max-w-[200px]">
                  {cfg.eyeCatcherText}
                </div>
              )}
              <div
                className="inline-flex items-center justify-center gap-1.5 text-white shadow-md rounded-full"
                data-testid={`wa-preview-launcher-${site.siteKey}`}
                style={{
                  background: `linear-gradient(135deg, ${cfg.primaryColor} 0%, ${cfg.primaryColor}dd 100%)`,
                  height: previewLauncherSize,
                  padding: cfg.launcherStyle === 'pill' ? '0 14px' : '0',
                  width: cfg.launcherStyle === 'pill' ? 'auto' : previewLauncherSize,
                }}
              >
                <IconChat size={previewLauncherIcon} />
                {cfg.launcherStyle === 'pill' && (
                  <span className="text-xs font-semibold" style={{ fontSize: previewLauncherFont }}>
                    {cfg.launcherText || t('在线咨询')}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
