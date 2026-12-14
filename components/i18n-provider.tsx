'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  DICTIONARIES,
  LOCALE_COOKIE,
  translateApiMessage,
  type Dictionary,
  type Locale,
  type TranslateParams,
} from '@/lib/i18n';

interface I18nContextValue {
  locale: Locale;
  dict: Dictionary;
  /** 取译文：`t('工作台')` / `t('角色：{role}', { role: a.role })` */
  t: (key: string, params?: TranslateParams) => string;
  /** 取服务端错误文案的译文：`tApi(j.error)` */
  tApi: (message: string) => string;
  setLocale: (locale: Locale) => void;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function interpolate(template: string, params?: TranslateParams): string {
  if (!params) return template;
  let out = template;
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    out = out.split(`{${k}}`).join(String(v));
  }
  return out;
}

export function I18nProvider({
  initialLocale,
  children,
}: {
  initialLocale: Locale;
  children: React.ReactNode;
}) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);

  const dict = useMemo(() => DICTIONARIES[locale] ?? DICTIONARIES.zh, [locale]);

  const t = useCallback(
    (key: string, params?: TranslateParams) => {
      const raw = dict[key] ?? DICTIONARIES.zh[key] ?? key;
      return interpolate(raw, params);
    },
    [dict],
  );

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      // cookie 存一年；path=/ 保证子路径部署下所有路由都带上
      document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
      window.localStorage.setItem(LOCALE_COOKIE, next);
    } catch {
      /* ignore */
    }
    if (typeof document !== 'undefined') {
      document.documentElement.lang = next === 'en' ? 'en' : 'zh-CN';
    }
  }, []);

  // 挂载后同步一次 <html lang>（服务端已按 cookie 设过，这里兜底 localStorage 的情况）
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale === 'en' ? 'en' : 'zh-CN';
    }
  }, [locale]);

  const tApi = useCallback(
    (message: string) => translateApiMessage(locale, message),
    [locale],
  );

  const value = useMemo<I18nContextValue>(
    () => ({ locale, dict, t, tApi, setLocale }),
    [locale, dict, t, tApi, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    // 没包 Provider 时退化：中文 + 直接返回 key（避免整页崩掉）
    return {
      locale: 'zh',
      dict: DICTIONARIES.zh,
      t: (key: string) => key,
      tApi: (message: string) => message,
      setLocale: () => {},
    };
  }
  return ctx;
}
