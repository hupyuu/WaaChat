'use client';

import { useI18n } from '@/components/i18n-provider';
import type { Locale } from '@/lib/i18n';

const OPTIONS: Array<{ code: Locale; label: string }> = [
  { code: 'zh', label: '中文' },
  { code: 'en', label: 'EN' },
];

/**
 * 语言切换器（中 / EN）。
 *
 * - 切换会写 cookie（服务端下次渲染直接生效）+ localStorage（客户端立即生效）
 * - 不刷新页面：Provider 状态一变，整页文案立刻重渲染
 */
export function LanguageSwitcher({
  className = '',
  variant = 'light',
}: {
  className?: string;
  /** light = 浅色背景；dark = 深色背景（工作台 / 后台顶栏） */
  variant?: 'light' | 'dark';
}) {
  const { locale, setLocale } = useI18n();
  const idle =
    variant === 'dark'
      ? 'text-slate-400 hover:text-white hover:bg-slate-700'
      : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100';
  const active =
    variant === 'dark'
      ? 'bg-blue-600 text-white'
      : 'bg-blue-600 text-white';
  return (
    <div className={`flex items-center gap-0.5 text-xs ${className}`} role="group" aria-label="Language">
      {OPTIONS.map((o) => (
        <button
          key={o.code}
          type="button"
          onClick={() => setLocale(o.code)}
          aria-pressed={locale === o.code}
          className={`px-2 py-1 rounded-md transition-colors ${
            locale === o.code ? active : idle
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
