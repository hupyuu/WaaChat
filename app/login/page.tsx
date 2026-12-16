'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { BrandLogo } from '@/components/brand-logo';
import { LanguageSwitcher } from '@/components/language-switcher';
import { useI18n } from '@/components/i18n-provider';

export default function LoginPage() {
  const router = useRouter();
  const { t, tApi } = useI18n();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!data.ok) throw new Error(data.error || t('登录失败'));
      router.push('/desk');
    } catch (err) {
      setError(err instanceof Error ? tApi(err.message) : t('登录失败'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[radial-gradient(ellipse_at_top,_#eff6ff_0%,_#f8fafc_55%,_#f1f5f9_100%)]">
      <div className="w-full max-w-[420px] waa-fade-up">
        <div className="bg-white/95 backdrop-blur rounded-2xl shadow-[0_12px_40px_-12px_rgba(15,23,42,0.12)] border border-slate-200/80 p-8">
          <div className="flex items-center gap-3 mb-7">
            <div className="p-1.5 rounded-2xl bg-blue-50 border border-blue-100/80">
              <BrandLogo size={36} className="rounded-xl" />
            </div>
            <div className="flex-1 min-w-0">
              <h1 className="text-lg font-bold tracking-tight text-slate-900">{t('WaaChat 客服中心')}</h1>
              <p className="text-xs text-slate-500 mt-0.5">{t('登录多站点实时客服工作台与管理后台')}</p>
            </div>
            <LanguageSwitcher />
          </div>

          <form onSubmit={onSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">{t('用户名')}</label>
              <input
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/50 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                autoFocus
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">{t('密码')}</label>
              <input
                type="password"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/50 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            {error && (
              <div className="text-xs text-rose-600 bg-rose-50 border border-rose-200/80 px-3.5 py-2.5 rounded-xl">
                {error}
              </div>
            )}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-[0.99] text-white font-medium text-sm shadow-sm shadow-blue-600/20 transition-all disabled:opacity-50"
            >
              {loading ? t('登录中…') : t('登录工作台')}
            </button>
          </form>
        </div>
        <div className="text-center text-[11px] text-slate-400 mt-5">
          WaaChat · LiveChat &amp; Omnichannel Support
        </div>
      </div>
    </div>
  );
}
