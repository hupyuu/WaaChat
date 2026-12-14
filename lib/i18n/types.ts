/**
 * 国际化基础设施（V1.6）
 * ------------------------------------------------------------
 * 设计目标：**不引入任何第三方 i18n 库**，用最小实现覆盖「中 / 英」双语。
 *
 * - 语言存 cookie（`waachat_lang`）→ 服务端 layout 能直接读到，`<html lang>` 不会闪；
 * - 词典按页面分文件（`lib/i18n/dictionaries/*.ts`），互不冲突，可并行维护；
 * - 占位符统一用 `{name}` 形式，`t('x.y', { name: '张三' })` 插值。
 */

export type Locale = 'zh' | 'en';

export const LOCALES: Locale[] = ['zh', 'en'];

export const LOCALE_LABEL: Record<Locale, string> = {
  zh: '中文',
  en: 'English',
};

export const LOCALE_COOKIE = 'waachat_lang';

export type Dictionary = Record<string, string>;

export type TranslateParams = Record<string, string | number | undefined | null>;

export function isLocale(v: unknown): v is Locale {
  return v === 'zh' || v === 'en';
}

export function normalizeLocale(v: unknown): Locale | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  if (!s) return null;
  if (s.startsWith('zh')) return 'zh';
  if (s.startsWith('en')) return 'en';
  return null;
}
