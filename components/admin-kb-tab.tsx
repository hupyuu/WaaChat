'use client';

import { useEffect, useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { IconSparkles } from '@/components/icons';
import type { SiteWidgetConfig } from '@/components/widget-appearance-editor';
import { AdminAiConfigCard } from '@/components/admin-ai-config-card';
import { AdminModal } from '@/components/admin-modal';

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
  const { t, tApi } = useI18n();
  const [siteId, setSiteId] = useState(() => (sites[0] ? String(sites[0].id) : ''));
  const selected = sites.find((s) => String(s.id) === siteId);

  const [botEnabled, setBotEnabled] = useState(true);
  const [botName, setBotName] = useState('智能助手');
  const [botFallback, setBotFallback] = useState('');
  const [botSaving, setBotSaving] = useState(false);

  const [entries, setEntries] = useState<KbEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [entryModalOpen, setEntryModalOpen] = useState(false);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [keywords, setKeywords] = useState('');
  const [category, setCategory] = useState('');

  useEffect(() => {
    if (!siteId && sites.length > 0) setSiteId(String(sites[0].id));
  }, [siteId, sites]);

  useEffect(() => {
    const s = sites.find((x) => String(x.id) === siteId);
    if (s) {
      setBotEnabled(s.widgetConfig.botEnabled !== false);
      setBotName(s.widgetConfig.botName || '智能助手');
      setBotFallback(s.widgetConfig.botFallback || '');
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
                resetForm();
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
            <h2 className="font-semibold text-slate-900">
              {t('知识库条目')} ({entries.length})
            </h2>
            <button
              type="button"
              onClick={openAddEntry}
              className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
              data-testid="open-kb-modal"
            >
              + {t('添加知识库条目')}
            </button>
          </div>
          {loading && <div className="text-xs text-slate-400">{t('加载中…')}</div>}
          {!loading && entries.length === 0 && (
            <div className="text-xs text-slate-400" data-testid="kb-empty">
              {t('暂无知识库条目')}
            </div>
          )}
          <div className="divide-y divide-slate-100">
            {entries.map((e) => (
              <div key={e.id} className="py-3 flex items-start justify-between gap-3" data-testid={`kb-row-${e.id}`}>
                <div className="min-w-0">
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
