'use client';

import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { IconSparkles } from '@/components/icons';
import type { SiteWidgetConfig } from '@/components/widget-appearance-editor';
import { AdminAiConfigCard } from '@/components/admin-ai-config-card';
import { AdminModal } from '@/components/admin-modal';
import { withBase } from '@/lib/base-path';
import {
  BOT_AVATAR_PRESETS,
  DEFAULT_BOT_AVATAR_URL,
  MAX_AVATAR_DISPLAY_SIZE,
  MIN_AVATAR_DISPLAY_SIZE,
  normalizeAvatarSize,
  resolveBotAvatarUrl,
} from '@/lib/avatars';
import {
  AI_KB_MAX_ENTRIES_PER_RUN,
  AI_KB_PROMPT_MAX_LEN,
  DEFAULT_AI_KB_PROMPT,
} from '@/lib/kb-ai-shared';

interface KbSite {
  id: number;
  siteKey: string;
  name: string;
  widgetConfig: SiteWidgetConfig;
}

interface KbEntry {
  id: number;
  siteId: number;
  question: string;
  answer: string;
  keywords: string;
  category: string;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

interface KbAiGenerateResult {
  generated: number;
  created: number;
  duplicates: number;
  invalid: number;
  limited: boolean;
  pages: number;
  websiteUrl: string;
}

const DEFAULT_BOT_FALLBACK = '抱歉，我暂时没有找到相关答案。您可以换个说法，或点击「转人工客服」。';

export function AdminKbTab({
  sites,
  notify,
  onSaved,
}: {
  sites: KbSite[];
  notify: (msg: string) => void;
  onSaved: () => void;
}) {
  const { t, tApi, locale } = useI18n();
  const [siteId, setSiteId] = useState(() => (sites[0] ? String(sites[0].id) : ''));
  const selected = sites.find((s) => String(s.id) === siteId);

  const [botEnabled, setBotEnabled] = useState(true);
  const [botName, setBotName] = useState('智能助手');
  const [botFallback, setBotFallback] = useState('');
  const [botAvatarUrl, setBotAvatarUrl] = useState(DEFAULT_BOT_AVATAR_URL);
  const [botAvatarSize, setBotAvatarSize] = useState<number | undefined>(undefined);
  const [botAvatarUploading, setBotAvatarUploading] = useState(false);
  const [botSaving, setBotSaving] = useState(false);
  const siteIdRef = useRef(siteId);

  const [entries, setEntries] = useState<KbEntry[]>([]);
  const [selectedKbIds, setSelectedKbIds] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [entryModalOpen, setEntryModalOpen] = useState(false);

  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState(DEFAULT_AI_KB_PROMPT);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiResult, setAiResult] = useState<KbAiGenerateResult | null>(null);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [keywords, setKeywords] = useState('');
  const [category, setCategory] = useState('');

  useEffect(() => {
    if (!siteId && sites.length > 0) setSiteId(String(sites[0].id));
  }, [siteId, sites]);

  useEffect(() => {
    siteIdRef.current = siteId;
  }, [siteId]);

  useEffect(() => {
    const s = sites.find((x) => String(x.id) === siteId);
    if (s) {
      setBotEnabled(s.widgetConfig.botEnabled !== false);
      setBotName(s.widgetConfig.botName || '智能助手');
      setBotFallback(s.widgetConfig.botFallback || '');
      setBotAvatarUrl(resolveBotAvatarUrl(s.widgetConfig.botAvatarUrl));
      setBotAvatarSize(s.widgetConfig.botAvatarSize);
    }
    let cancelled = false;
    if (!siteId) {
      setEntries([]);
      return;
    }
    setLoading(true);
    void (async () => {
      try {
        const res = await fetch(`/api/admin/kb?siteId=${siteId}`);
        const json = (await res.json()) as { ok: boolean; data?: { entries: KbEntry[] }; error?: string };
        if (cancelled) return;
        if (!json.ok || !json.data) {
          notify(json.error ? tApi(json.error) : t('知识库加载失败'));
          setEntries([]);
          return;
        }
        setEntries(json.data.entries);
      } catch {
        if (!cancelled) notify(t('知识库加载失败'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteId, sites]);

  useEffect(() => {
    const validIds = new Set(entries.map((entry) => entry.id));
    setSelectedKbIds((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set([...prev].filter((id) => validIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [entries]);

  const refreshEntries = async () => {
    if (!siteId) return;
    const res = await fetch(`/api/admin/kb?siteId=${siteId}`);
    const json = (await res.json()) as { ok: boolean; data?: { entries: KbEntry[] }; error?: string };
    if (json.ok && json.data) setEntries(json.data.entries);
  };

  const resetForm = () => {
    setEditingId(null);
    setQuestion('');
    setAnswer('');
    setKeywords('');
    setCategory('');
  };

  const openAddEntry = () => {
    resetForm();
    setEntryModalOpen(true);
  };

  const closeEntryModal = () => {
    setEntryModalOpen(false);
    resetForm();
  };

  const openAiModal = () => {
    setAiError('');
    setAiResult(null);
    if (!aiPrompt.trim()) setAiPrompt(DEFAULT_AI_KB_PROMPT);
    setAiModalOpen(true);
  };

  const closeAiModal = () => {
    setAiModalOpen(false);
    setAiError('');
    setAiResult(null);
  };

  const runAiGenerate = async () => {
    if (!selected) {
      notify(t('请选择站点'));
      return;
    }
    if (aiGenerating) return;
    const prompt = aiPrompt.trim();
    if (!prompt) {
      setAiError(t('请输入提示词'));
      return;
    }

    setAiGenerating(true);
    setAiError('');
    setAiResult(null);
    try {
      const res = await fetch('/api/admin/kb/ai-generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ siteId: selected.id, prompt }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok: boolean;
        data?: { result: KbAiGenerateResult };
        error?: string;
      };
      if (!json.ok || !json.data?.result) {
        const message = json.error ? tApi(json.error) : t('AI 添加知识库失败');
        setAiError(message);
        notify(message);
        return;
      }

      const result = json.data.result;
      setAiResult(result);
      try {
        await refreshEntries();
      } catch {
        // 知识库已经写入；列表刷新失败时保留成功结果，用户可手动刷新。
      }
      notify(result.created > 0 ? t('AI 添加完成') : t('AI 未新增知识库条目'));
    } catch {
      const message = t('AI 添加知识库失败');
      setAiError(message);
      notify(message);
    } finally {
      setAiGenerating(false);
    }
  };

  const uploadBotAvatar = async (file: File) => {
    if (botAvatarUploading) return;
    const targetSiteId = siteId;
    setBotAvatarUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('kind', 'avatar');
      const up = await fetch('/api/admin/upload', { method: 'POST', body: fd });
      const uj = (await up.json().catch(() => ({}))) as {
        ok: boolean;
        error?: string;
        data?: { url?: string };
      };
      if (!uj.ok || !uj.data?.url) {
        notify(uj.error ? tApi(uj.error) : t('头像上传失败'));
        return;
      }
      // 上传期间切换了站点时，不要把旧站点的上传结果写到新站点。
      if (siteIdRef.current === targetSiteId) setBotAvatarUrl(uj.data.url);
    } catch {
      notify(t('头像上传失败'));
    } finally {
      setBotAvatarUploading(false);
    }
  };

  const saveBot = async () => {
    if (!selected) return;
    setBotSaving(true);
    try {
      const res = await fetch(`/api/admin/sites/${selected.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          widgetConfig: {
            botEnabled,
            botName: botName.trim() || '智能助手',
            botFallback: botFallback.trim(),
            botAvatarUrl: resolveBotAvatarUrl(botAvatarUrl),
            botAvatarSize: normalizeAvatarSize(botAvatarSize) ?? 0,
          },
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) {
        notify(json.error ? tApi(json.error) : t('保存机器人设置失败'));
        return;
      }
      notify(t('机器人设置已保存'));
      onSaved();
    } finally {
      setBotSaving(false);
    }
  };

  const saveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || saving) return;
    setSaving(true);
    try {
      const url = editingId ? `/api/admin/kb/${editingId}` : '/api/admin/kb';
      const res = await fetch(url, {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(editingId ? {} : { siteId: selected.id }),
          question,
          answer,
          keywords,
          category,
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) {
        notify(json.error ? tApi(json.error) : t('保存知识库失败'));
        return;
      }
      notify(editingId ? t('知识库条目已更新') : t('知识库条目已添加'));
      resetForm();
      setEntryModalOpen(false);
      await refreshEntries();
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (e: KbEntry) => {
    setEntryModalOpen(true);
    setEditingId(e.id);
    setQuestion(e.question);
    setAnswer(e.answer);
    setKeywords(e.keywords);
    setCategory(e.category);
  };

  const toggleEntry = async (e: KbEntry) => {
    const res = await fetch(`/api/admin/kb/${e.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: !e.isActive }),
    });
    const json = (await res.json()) as { ok: boolean; error?: string };
    if (!json.ok) {
      notify(json.error ? tApi(json.error) : t('保存知识库失败'));
      return;
    }
    await refreshEntries();
  };

  const removeEntry = async (e: KbEntry) => {
    if (!confirm(t('确定删除知识库条目「{question}」？', { question: e.question }))) return;
    const res = await fetch(`/api/admin/kb/${e.id}`, { method: 'DELETE' });
    const json = (await res.json()) as { ok: boolean; error?: string };
    if (!json.ok) {
      notify(json.error ? tApi(json.error) : t('删除失败'));
      return;
    }
    if (editingId === e.id) closeEntryModal();
    await refreshEntries();
  };

  const toggleKbSelection = (id: number, checked: boolean) => {
    setSelectedKbIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const removeSelectedEntries = async () => {
    const ids = Array.from(selectedKbIds);
    if (ids.length === 0) return;
    if (!confirm(t('确定删除选中的 {n} 条知识库条目？', { n: ids.length }))) return;
    let deleted = 0;
    try {
      const res = await fetch('/api/admin/kb/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { deleted: number };
        error?: string;
      };
      if (!json.ok || !json.data) {
        notify(json.error ? tApi(json.error) : t('批量删除失败'));
        return;
      }
      deleted = json.data.deleted;
    } catch {
      notify(t('批量删除失败'));
      return;
    }
    setSelectedKbIds(new Set());
    if (editingId !== null && ids.includes(editingId)) closeEntryModal();
    try {
      await refreshEntries();
    } catch {
      // 删除已成功；列表刷新失败时保留成功提示，用户可手动刷新。
    }
    notify(t('已删除 {n} 条知识库条目', { n: deleted }));
  };

  const allSelected = entries.length > 0 && entries.every((entry) => selectedKbIds.has(entry.id));
  const someSelected = entries.some((entry) => selectedKbIds.has(entry.id));

  return (
    <div className="space-y-6" data-testid="admin-kb-tab">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <h2 className="font-semibold text-slate-900 flex items-center gap-2">
          <IconSparkles size={16} className="text-blue-600" />
          <span>{t('知识库问答机器人')}</span>
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">{t('站点')}</label>
            <select
              className="w-full border border-slate-200 rounded-lg px-2.5 py-2 bg-white"
              value={siteId}
              onChange={(e) => {
                setSiteId(e.target.value);
                setSelectedKbIds(new Set());
                resetForm();
                setAiModalOpen(false);
                setAiPrompt(DEFAULT_AI_KB_PROMPT);
                setAiError('');
                setAiResult(null);
              }}
              data-testid="kb-site-select"
            >
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.siteKey})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">{t('机器人名称')}</label>
            <input
              className="w-full border border-slate-200 rounded-lg px-2.5 py-2 bg-white"
              maxLength={40}
              value={botName}
              onChange={(e) => setBotName(e.target.value)}
              data-testid="kb-bot-name"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">{t('运行方式')}</label>
            <label className="flex items-center gap-2 h-[34px] cursor-pointer">
              <input
                type="checkbox"
                checked={botEnabled}
                onChange={(e) => setBotEnabled(e.target.checked)}
                data-testid="kb-bot-enabled"
              />
              <span className="text-slate-700 text-[11px]">
                {t('启用机器人问答（新会话默认由机器人接待）')}
              </span>
            </label>
          </div>
        </div>
        <div className="border-t border-slate-100 pt-3 text-xs" data-testid="kb-bot-avatar-section">
          <div className="text-[11px] text-slate-500 mb-1.5">{t('机器人头像')}</div>
          <div className="flex flex-wrap items-start gap-3">
            <div
              className="w-14 h-14 shrink-0 rounded-full overflow-hidden bg-slate-50 ring-1 ring-slate-200 shadow-sm"
              data-testid="kb-bot-avatar-preview"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={withBase(resolveBotAvatarUrl(botAvatarUrl))}
                alt={t('机器人头像')}
                className="w-full h-full object-cover"
                data-testid="kb-bot-avatar-preview-img"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                {BOT_AVATAR_PRESETS.map((preset, index) => {
                  const active = resolveBotAvatarUrl(botAvatarUrl) === preset.url;
                  const label = locale === 'en' ? preset.labelEn : preset.label;
                  return (
                    <button
                      key={preset.url}
                      type="button"
                      title={label}
                      aria-label={label}
                      aria-pressed={active}
                      disabled={botAvatarUploading}
                      onClick={() => setBotAvatarUrl(preset.url)}
                      className={`w-10 h-10 rounded-full overflow-hidden border-2 transition disabled:opacity-60 ${
                        active ? 'border-blue-500 ring-2 ring-blue-100' : 'border-slate-200 hover:border-slate-400'
                      }`}
                      data-testid={`kb-bot-avatar-preset-${index}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={withBase(preset.url)} alt={label} className="w-full h-full object-cover" />
                    </button>
                  );
                })}
                <label
                  title={t('自定义上传')}
                  className={`w-10 h-10 rounded-full border-2 border-dashed border-slate-300 hover:border-blue-400 flex items-center justify-center text-slate-400 bg-white cursor-pointer select-none ${
                    botAvatarUploading ? 'opacity-60 cursor-wait' : ''
                  }`}
                >
                  <span className="text-lg leading-none">{botAvatarUploading ? '…' : '+'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="sr-only"
                    disabled={botAvatarUploading}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) void uploadBotAvatar(f);
                    }}
                    data-testid="kb-bot-avatar-upload"
                  />
                </label>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <label className="text-[11px] text-slate-500" htmlFor="kb-bot-avatar-size">
                  {t('机器人头像大小（px）')}
                </label>
                <input
                  id="kb-bot-avatar-size"
                  type="number"
                  min={MIN_AVATAR_DISPLAY_SIZE}
                  max={MAX_AVATAR_DISPLAY_SIZE}
                  step={1}
                  className="w-24 border border-slate-200 rounded-lg px-2 py-1 bg-white"
                  placeholder={t('默认')}
                  value={botAvatarSize ?? ''}
                  onChange={(e) =>
                    setBotAvatarSize(e.target.value === '' ? undefined : Number(e.target.value))
                  }
                  onBlur={(e) => setBotAvatarSize(normalizeAvatarSize(e.target.value))}
                  data-testid="kb-bot-avatar-size"
                />
                <span className="text-[10px] text-slate-400">
                  {t('留空使用默认尺寸（聊天 26px、工作台 30px）。')}
                </span>
              </div>
              <p className="text-[10px] text-slate-400 mt-1.5">
                {t('机器人头像会显示在访客聊天窗和工作台；选择后点击「保存机器人设置」生效。')}
              </p>
            </div>
          </div>
        </div>
        <div className="text-xs">
          <label className="block text-[11px] text-slate-500 mb-1">
            {t('兜底回复（未命中知识库时）')}
          </label>
          <textarea
            rows={2}
            maxLength={500}
            className="w-full border border-slate-200 rounded-lg px-3 py-2 bg-white text-xs"
            placeholder={DEFAULT_BOT_FALLBACK}
            value={botFallback}
            onChange={(e) => setBotFallback(e.target.value)}
            data-testid="kb-bot-fallback"
          />
          <p className="text-[10px] text-slate-400 mt-1">
            {t('机器人会按「问题 + 关键词」匹配访客消息；匹配不到时返回兜底回复，并在回复里给出「转人工客服」链接。')}
          </p>
        </div>
        <button
          type="button"
          disabled={botSaving}
          onClick={() => void saveBot()}
          className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium disabled:opacity-50"
          data-testid="kb-save-bot"
        >
          {botSaving ? t('保存中…') : t('保存机器人设置')}
        </button>
      </div>

      {selected && <AdminAiConfigCard siteId={selected.id} notify={notify} />}

      {aiModalOpen && (
        <AdminModal
          title={t('AI添加')}
          onClose={closeAiModal}
          size="lg"
          testId="kb-ai-modal"
        >
          <div className="space-y-4 text-sm">
            <p className="text-xs leading-6 text-slate-500">
              {t(
                'AI 会读取提示词中的网站内容，生成客服问答知识库并自动添加。会自动跳过与现有知识库重复的内容，每次最多添加 {max} 条。',
                { max: AI_KB_MAX_ENTRIES_PER_RUN },
              )}
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {t('提示词')}
              </label>
              <textarea
                rows={5}
                maxLength={AI_KB_PROMPT_MAX_LEN}
                className="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs leading-6"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                data-testid="kb-ai-prompt"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                {t(
                  '请把提示词中的 *** 替换成你的网站地址，例如 https://www.example.com。AI 会读取该地址及同域名下的少量页面。',
                )}
              </p>
            </div>
            {aiError && (
              <div
                className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
                data-testid="kb-ai-error"
              >
                {aiError}
              </div>
            )}
            {aiResult && (
              <div
                className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 space-y-1"
                data-testid="kb-ai-result"
              >
                <div className="font-medium">{t('AI 添加完成')}</div>
                <div>
                  {t(
                    'AI 生成 {generated} 条，新增 {created} 条，跳过重复 {duplicates} 条，忽略无效 {invalid} 条',
                    {
                      generated: aiResult.generated,
                      created: aiResult.created,
                      duplicates: aiResult.duplicates,
                      invalid: aiResult.invalid,
                    },
                  )}
                </div>
                <div className="text-emerald-700/80 break-all">
                  {t('已读取 {pages} 个网站页面', { pages: aiResult.pages })} ·{' '}
                  {aiResult.websiteUrl}
                </div>
                {aiResult.limited && (
                  <div className="text-amber-700">
                    {t('AI 返回超过 {max} 条，已按上限处理。', {
                      max: AI_KB_MAX_ENTRIES_PER_RUN,
                    })}
                  </div>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void runAiGenerate()}
                disabled={aiGenerating || !selected}
                className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium disabled:opacity-50"
                data-testid="kb-ai-submit"
              >
                {aiGenerating ? t('AI 正在读取网站并生成…') : t('开始生成并添加')}
              </button>
              <button
                type="button"
                onClick={closeAiModal}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 text-xs hover:bg-slate-50"
              >
                {t('关闭')}
              </button>
              {aiGenerating && (
                <span className="text-[11px] text-slate-400">
                  {t('读取网站和生成可能需要几分钟，请勿关闭弹窗。')}
                </span>
              )}
            </div>
          </div>
        </AdminModal>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {entryModalOpen && (
          <AdminModal
            title={editingId ? t('编辑知识库条目') : t('新增知识库条目')}
            onClose={closeEntryModal}
            size="lg"
            testId="kb-modal"
          >
            <form onSubmit={(e) => void saveEntry(e)} className="space-y-3 text-sm">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {t('问题（访客问法）')}
              </label>
              <input
                className="w-full border border-slate-200 rounded-lg px-3 py-2"
                maxLength={255}
                placeholder={t('例如：如何申请退款')}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                required
                data-testid="kb-question"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {t('答案（机器人回复）')}
              </label>
              <textarea
                rows={4}
                maxLength={8000}
                className="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs"
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                required
                data-testid="kb-answer"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {t('关键词（可选，逗号或换行分隔）')}
              </label>
              <textarea
                rows={2}
                maxLength={500}
                className="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono"
                placeholder={t('关键词用于提高命中率，例如：退款, 退款流程')}
                value={keywords}
                onChange={(e) => setKeywords(e.target.value)}
                data-testid="kb-keywords"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {t('分类（可选）')}
              </label>
              <input
                className="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs"
                maxLength={40}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                data-testid="kb-category"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={saving || !selected}
                className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium disabled:opacity-50"
                data-testid="kb-submit"
              >
                {saving ? t('保存中…') : editingId ? t('保存修改') : t('添加知识库条目')}
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={closeEntryModal}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 text-xs hover:bg-slate-50"
                  data-testid="kb-cancel-edit"
                >
                  {t('取消编辑')}
                </button>
              )}
            </div>
            </form>
          </AdminModal>
        )}

        <div className="lg:col-span-12 bg-white rounded-2xl border border-slate-200 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                className="h-3.5 w-3.5 accent-blue-600"
                checked={allSelected}
                onChange={(event) => {
                  if (event.target.checked) {
                    setSelectedKbIds(new Set(entries.map((entry) => entry.id)));
                  } else {
                    setSelectedKbIds(new Set());
                  }
                }}
                ref={(el) => {
                  if (el) el.indeterminate = someSelected && !allSelected;
                }}
                disabled={loading || entries.length === 0}
                aria-label={t('全选知识库条目')}
                data-testid="kb-select-all"
              />
              <h2 className="font-semibold text-slate-900">
                {t('知识库条目')} ({entries.length})
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {selectedKbIds.size > 0 && (
                <span className="text-xs text-slate-500" data-testid="kb-selected-count">
                  {t('已选 {n} 项', { n: selectedKbIds.size })}
                </span>
              )}
              <button
                type="button"
                onClick={() => void removeSelectedEntries()}
                disabled={selectedKbIds.size === 0 || loading}
                className="px-3.5 py-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed"
                data-testid="kb-bulk-delete"
              >
                {t('批量删除')}
              </button>
              <button
                type="button"
                onClick={openAiModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-medium"
                data-testid="open-kb-ai-modal"
              >
                <IconSparkles size={14} />
                {t('AI添加')}
              </button>
              <button
                type="button"
                onClick={openAddEntry}
                className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
                data-testid="open-kb-modal"
              >
                + {t('添加知识库条目')}
              </button>
            </div>
          </div>
          {loading && <div className="text-xs text-slate-400">{t('加载中…')}</div>}
          {!loading && entries.length === 0 && (
            <div className="text-xs text-slate-400" data-testid="kb-empty">
              {t('暂无知识库条目')}
            </div>
          )}
          <div className="divide-y divide-slate-100">
            {entries.map((e) => (
              <div key={e.id} className="py-3 flex items-start gap-3" data-testid={`kb-row-${e.id}`}>
                <input
                  type="checkbox"
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-blue-600"
                  checked={selectedKbIds.has(e.id)}
                  onChange={(event) => toggleKbSelection(e.id, event.target.checked)}
                  aria-label={t('选择知识库条目「{question}」', { question: e.question })}
                  data-testid={`kb-select-${e.id}`}
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-slate-800 break-words">
                    {e.question}
                    {!e.isActive && (
                      <span className="ml-1.5 text-[10px] text-slate-400">({t('停用')})</span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 mt-1 whitespace-pre-wrap break-words">{e.answer}</div>
                  <div className="text-[10px] text-slate-400 mt-1 flex flex-wrap gap-x-3 gap-y-1">
                    {e.keywords && <span>{t('关键词')}: {e.keywords}</span>}
                    {e.category && <span>{t('分类')}: {e.category}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 text-xs">
                  <button
                    type="button"
                    onClick={() => startEdit(e)}
                    className="text-blue-600 hover:underline"
                    data-testid={`kb-edit-${e.id}`}
                  >
                    {t('编辑')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleEntry(e)}
                    className="text-slate-500 hover:underline"
                    data-testid={`kb-toggle-${e.id}`}
                  >
                    {e.isActive ? t('停用') : t('启用')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void removeEntry(e)}
                    className="text-red-500 hover:underline"
                    data-testid={`kb-delete-${e.id}`}
                  >
                    {t('删除')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
