'use client';

import { useEffect, useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { IconClose, IconHelpCircle, IconSparkles } from '@/components/icons';
import { DEFAULT_AI_SYSTEM_PROMPT } from '@/lib/ai-defaults';

interface AiConfigAdmin {
  siteId: number;
  enabled: boolean;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  systemPrompt: string;
  timeoutSec: number;
  dailyLimitPerIp: number;
}

const DEFAULT_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_MODEL = 'gpt-4o-mini';
const DEFAULT_TIMEOUT_SEC = 20;
const DEFAULT_DAILY_LIMIT_PER_IP = 50;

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
  const [dailyLimitPerIp, setDailyLimitPerIp] = useState(DEFAULT_DAILY_LIMIT_PER_IP);
  const [promptModalOpen, setPromptModalOpen] = useState(false);
  const [promptDraft, setPromptDraft] = useState(DEFAULT_AI_SYSTEM_PROMPT);

  const applyConfig = (c: AiConfigAdmin) => {
    setEnabled(Boolean(c.enabled));
    setBaseUrl(c.baseUrl || DEFAULT_BASE_URL);
    setModel(c.model || DEFAULT_MODEL);
    setHasApiKey(Boolean(c.hasApiKey));
    setSystemPrompt(c.systemPrompt || '');
    setTimeoutSec(Number(c.timeoutSec) || DEFAULT_TIMEOUT_SEC);
    setDailyLimitPerIp(
      c.dailyLimitPerIp === undefined || c.dailyLimitPerIp === null
        ? DEFAULT_DAILY_LIMIT_PER_IP
        : Number(c.dailyLimitPerIp),
    );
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

  const save = async (promptOverride?: string): Promise<boolean> => {
    if (saving) return false;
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
          systemPrompt: promptOverride !== undefined ? promptOverride : systemPrompt,
          timeoutSec: Number(timeoutSec),
          dailyLimitPerIp: Number(dailyLimitPerIp),
        }),
      });
      const json = (await res.json()) as { ok: boolean; data?: { config: AiConfigAdmin }; error?: string };
      if (!json.ok || !json.data) {
        notify(json.error ? tApi(json.error) : t('保存 AI 配置失败'));
        return false;
      }
      applyConfig(json.data.config);
      setApiKey('');
      setClearKey(false);
      notify(t('AI 配置已保存'));
      return true;
    } catch {
      notify(t('保存 AI 配置失败'));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const openPromptModal = () => {
    // 图标固定用于查看「系统默认提示词」；编辑后保存会写入站点自定义提示词
    setPromptDraft(DEFAULT_AI_SYSTEM_PROMPT);
    setPromptModalOpen(true);
  };

  const applyPromptModal = async () => {
    const draft = promptDraft.trim();
    // 与默认模板完全一致时仍然存空串，保留「留空 = 跟随系统默认」的语义
    const next = draft === DEFAULT_AI_SYSTEM_PROMPT.trim() ? '' : draft;
    setSystemPrompt(next);
    const saved = await save(next);
    if (saved) setPromptModalOpen(false);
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
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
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
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">{t('单 IP 每日 AI 回答上限')}</label>
              <input
                type="number"
                min={0}
                max={100000}
                step={1}
                className="w-full border border-slate-200 rounded-lg px-3 py-2"
                value={dailyLimitPerIp}
                onChange={(e) => setDailyLimitPerIp(Number(e.target.value))}
                data-testid="ai-daily-limit"
              />
            </div>
          </div>
          <p className="text-[10px] text-slate-400 -mt-2">
            {t(
              '按站点统计单个 IP 每日调用 AI 的次数，0 表示不限制；超过上限会自动回退到知识库匹配。',
            )}
          </p>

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
            <div className="flex items-center justify-between gap-2 mb-1">
              <label htmlFor="ai-system-prompt" className="block text-[11px] text-slate-500">
                {t('系统提示词（留空使用默认）')}
              </label>
              <button
                type="button"
                onClick={openPromptModal}
                title={t('查看系统默认提示词')}
                aria-label={t('查看系统默认提示词')}
                className="inline-flex items-center justify-center w-6 h-6 rounded-md border border-slate-200 text-slate-500 hover:text-blue-600 hover:border-blue-300 hover:bg-blue-50 transition-colors"
                data-testid="ai-prompt-help"
              >
                <IconHelpCircle size={14} />
              </button>
            </div>
            <textarea
              id="ai-system-prompt"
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

      {promptModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t('系统提示词')}
          data-testid="ai-prompt-modal"
        >
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setPromptModalOpen(false)} />
          <div className="relative w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">{t('系统提示词')}</h3>
              <button
                type="button"
                onClick={() => setPromptModalOpen(false)}
                aria-label={t('关闭')}
                className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <IconClose size={15} />
              </button>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              {t(
                '留空时使用系统默认提示词；下方为系统默认提示词，可直接编辑并保存为自定义提示词。',
              )}
            </p>
            {systemPrompt.trim() && (
              <p className="text-[11px] text-amber-600 leading-relaxed">
                {t('当前已使用自定义提示词；此处显示系统默认提示词，保存后会覆盖为新的自定义提示词。')}
              </p>
            )}
            <textarea
              rows={10}
              maxLength={4000}
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono leading-relaxed"
              value={promptDraft}
              onChange={(e) => setPromptDraft(e.target.value)}
              data-testid="ai-prompt-textarea"
            />
            <p className="text-[10px] text-slate-400 leading-relaxed">
              {t(
                '支持 {siteName} / {botName} 占位符；知识库内容和转人工约定由系统自动追加，无需在提示词中重复。',
              )}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setPromptDraft(DEFAULT_AI_SYSTEM_PROMPT)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs"
                data-testid="ai-prompt-reset"
              >
                {t('恢复默认')}
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPromptModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs"
                >
                  {t('取消')}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void applyPromptModal()}
                  className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium disabled:opacity-50"
                  data-testid="ai-prompt-save"
                >
                  {saving ? t('保存中…') : t('保存并应用')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
