'use client';

import { useEffect, useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { IconSparkles } from '@/components/icons';

interface AiConfigAdmin {
  siteId: number;
  enabled: boolean;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  systemPrompt: string;
  timeoutSec: number;
}

const DEFAULT_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_MODEL = 'gpt-4o-mini';
const DEFAULT_TIMEOUT_SEC = 20;

export function AdminAiConfigCard({
  siteId,
  notify,
}: {
  siteId: number;
  notify: (msg: string) => void;
}) {
  const { t, tApi } = useI18n();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const [enabled, setEnabled] = useState(false);
  const [baseUrl, setBaseUrl] = useState(DEFAULT_BASE_URL);
  const [model, setModel] = useState(DEFAULT_MODEL);
  const [apiKey, setApiKey] = useState('');
  const [hasApiKey, setHasApiKey] = useState(false);
  const [clearKey, setClearKey] = useState(false);
  const [systemPrompt, setSystemPrompt] = useState('');
  const [timeoutSec, setTimeoutSec] = useState(DEFAULT_TIMEOUT_SEC);

  const applyConfig = (c: AiConfigAdmin) => {
    setEnabled(Boolean(c.enabled));
    setBaseUrl(c.baseUrl || DEFAULT_BASE_URL);
    setModel(c.model || DEFAULT_MODEL);
    setHasApiKey(Boolean(c.hasApiKey));
    setSystemPrompt(c.systemPrompt || '');
    setTimeoutSec(Number(c.timeoutSec) || DEFAULT_TIMEOUT_SEC);
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setApiKey('');
    setClearKey(false);
    void (async () => {
      try {
        const res = await fetch(`/api/admin/ai?siteId=${siteId}`);
        const json = (await res.json()) as { ok: boolean; data?: { config: AiConfigAdmin }; error?: string };
        if (cancelled) return;
        if (!json.ok || !json.data) {
          notify(json.error ? tApi(json.error) : t('AI 配置加载失败'));
          return;
        }
        applyConfig(json.data.config);
      } catch {
        if (!cancelled) notify(t('AI 配置加载失败'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteId]);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const res = await fetch('/api/admin/ai', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          siteId,
          enabled,
          baseUrl,
          model,
          apiKey: apiKey.trim(),
          clearApiKey: clearKey,
          systemPrompt,
          timeoutSec: Number(timeoutSec),
        }),
      });
      const json = (await res.json()) as { ok: boolean; data?: { config: AiConfigAdmin }; error?: string };
      if (!json.ok || !json.data) {
        notify(json.error ? tApi(json.error) : t('保存 AI 配置失败'));
        return;
      }
      applyConfig(json.data.config);
      setApiKey('');
      setClearKey(false);
      notify(t('AI 配置已保存'));
    } catch {
      notify(t('保存 AI 配置失败'));
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    if (testing) return;
    setTesting(true);
    try {
      const res = await fetch('/api/admin/ai/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          siteId,
          baseUrl,
          model,
          apiKey: apiKey.trim() || undefined,
          timeoutSec: Number(timeoutSec),
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) {
        notify(json.error ? tApi(json.error) : t('AI 连接失败'));
        return;
      }
      notify(t('AI 连接正常'));
    } catch {
      notify(t('AI 连接失败'));
    } finally {
      setTesting(false);
    }
  };

  return (
    <div data-testid="ai-config-card" className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-slate-900 flex items-center gap-2">
          <IconSparkles size={16} className="text-blue-600" />
          <span>{t('AI 模型回答（可选）')}</span>
        </h2>
        <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-700">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            data-testid="ai-enabled"
          />
          <span>{t('启用 AI 模型回答')}</span>
        </label>
      </div>

      <p className="text-[11px] text-slate-500 leading-relaxed">
        {t(
          '开启后由 AI 生成机器人回复；当前站点的知识库条目会自动作为参考资料。AI 调用失败或超时会自动回退到知识库关键词匹配。仅在站点启用「机器人问答」时生效。',
        )}
      </p>

      {loading ? (
        <div className="text-xs text-slate-400">{t('加载中…')}</div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="md:col-span-2">
              <label className="block text-[11px] text-slate-500 mb-1">{t('API 地址（OpenAI 兼容）')}</label>
              <input
                className="w-full border border-slate-200 rounded-lg px-3 py-2 font-mono"
                spellCheck={false}
                placeholder={DEFAULT_BASE_URL}
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                data-testid="ai-base-url"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">{t('超时（秒）')}</label>
              <input
                type="number"
                min={3}
                max={60}
                className="w-full border border-slate-200 rounded-lg px-3 py-2"
                value={timeoutSec}
                onChange={(e) => setTimeoutSec(Number(e.target.value))}
                data-testid="ai-timeout"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">{t('模型名称')}</label>
              <input
                className="w-full border border-slate-200 rounded-lg px-3 py-2 font-mono"
                spellCheck={false}
                placeholder={DEFAULT_MODEL}
                value={model}
                onChange={(e) => setModel(e.target.value)}
                data-testid="ai-model"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-[11px] text-slate-500 mb-1">{t('API Key')}</label>
              <input
                type="password"
                autoComplete="off"
                className="w-full border border-slate-200 rounded-lg px-3 py-2 font-mono"
                placeholder={hasApiKey ? t('已配置，留空保持不变') : 'sk-...'}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                data-testid="ai-api-key"
              />
              {hasApiKey && (
                <label className="mt-1.5 inline-flex items-center gap-1.5 cursor-pointer text-[11px] text-slate-500">
                  <input
                    type="checkbox"
                    checked={clearKey}
                    onChange={(e) => setClearKey(e.target.checked)}
                    data-testid="ai-clear-key"
                  />
                  <span>{t('清除已保存的 API Key')}</span>
                </label>
              )}
            </div>
          </div>

          <div className="text-xs">
            <label className="block text-[11px] text-slate-500 mb-1">{t('系统提示词（留空使用默认）')}</label>
            <textarea
              rows={4}
              maxLength={4000}
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs"
              placeholder={t('留空使用默认提示词（知识库优先，答不了时转人工）')}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              data-testid="ai-system-prompt"
            />
            <p className="text-[10px] text-slate-400 mt-1">
              {t('默认提示词已约定答不了时输出 [[TRANSFER]]，系统会改为兜底回复并在回复里给出转人工链接。')}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving || loading}
              onClick={() => void save()}
              className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium disabled:opacity-50"
              data-testid="ai-save"
            >
              {saving ? t('保存中…') : t('保存 AI 配置')}
            </button>
            <button
              type="button"
              disabled={testing || loading}
              onClick={() => void test()}
              className="px-3.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium disabled:opacity-50"
              data-testid="ai-test"
            >
              {testing ? t('测试中…') : t('测试连接')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
