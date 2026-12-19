'use client';

import { useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { IconHelpCircle } from '@/components/icons';
import type { SiteWidgetConfig } from '@/components/widget-appearance-editor';

export interface PreChatFieldCfg {
  key: string;
  label: string;
  type: 'text' | 'email' | 'tel' | 'select';
  required: boolean;
  placeholder?: string;
  options?: string[];
}

export interface SiteFaqCfg {
  id: string;
  question: string;
  answer: string;
}

const DEFAULT_PRECHAT_FIELDS: PreChatFieldCfg[] = [
  { key: 'name', label: '您的称呼', type: 'text', required: true, placeholder: '请输入姓名或昵称' },
  { key: 'email', label: '联系邮箱', type: 'email', required: false, placeholder: 'name@example.com' },
  { key: 'orderNo', label: '订单号（选填）', type: 'text', required: false, placeholder: '例如：ORD-20260001' },
  {
    key: 'topic',
    label: '咨询类型',
    type: 'select',
    required: false,
    options: ['售前咨询', '订单与物流', '退换货 / 售后', '其他问题'],
  },
];

export function EcommerceConfigEditor({
  site,
  notify,
  onSaved,
  defaultOpen = false,
}: {
  site: {
    id: number;
    siteKey: string;
    widgetConfig: SiteWidgetConfig & {
      requirePreChatForm?: boolean;
      preChatTitle?: string;
      preChatFields?: PreChatFieldCfg[];
      quickQuestions?: string[];
      faqs?: SiteFaqCfg[];
    };
  };
  notify: (msg: string) => void;
  onSaved: () => void;
  defaultOpen?: boolean;
}) {
  const { t, tApi } = useI18n();
  const [open, setOpen] = useState(defaultOpen);
  const [saving, setSaving] = useState(false);

  const [requirePreChat, setRequirePreChat] = useState(Boolean(site.widgetConfig.requirePreChatForm));
  const [preChatTitle, setPreChatTitle] = useState(
    site.widgetConfig.preChatTitle || '开始咨询前，请填写基本信息',
  );
  const [preChatFields, setPreChatFields] = useState<PreChatFieldCfg[]>(
    site.widgetConfig.preChatFields && site.widgetConfig.preChatFields.length > 0
      ? site.widgetConfig.preChatFields
      : DEFAULT_PRECHAT_FIELDS,
  );
  const [quickQuestionsText, setQuickQuestionsText] = useState(
    (site.widgetConfig.quickQuestions || []).join('\n'),
  );
  const [faqs, setFaqs] = useState<SiteFaqCfg[]>(site.widgetConfig.faqs || []);
  const [newFaqQ, setNewFaqQ] = useState('');
  const [newFaqA, setNewFaqA] = useState('');

  const addFaq = () => {
    const q = newFaqQ.trim();
    const a = newFaqA.trim();
    if (!q || !a) return;
    setFaqs((prev) => [...prev, { id: `faq_${Date.now().toString(36)}`, question: q, answer: a }]);
    setNewFaqQ('');
    setNewFaqA('');
  };

  const save = async () => {
    setSaving(true);
    try {
      const quickQuestions = quickQuestionsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 6);

      const res = await fetch(`/api/admin/sites/${site.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          widgetConfig: {
            requirePreChatForm: requirePreChat,
            preChatTitle: preChatTitle.trim() || '开始咨询前，请填写基本信息',
            preChatFields,
            quickQuestions,
            faqs: faqs.slice(0, 20),
          },
        }),
      });
      const j = (await res.json()) as { ok: boolean; error?: string };
      if (!j.ok) {
        notify(j.error ? tApi(j.error) : t('保存失败'));
        return;
      }
      notify(t('聊前表单与自助 FAQ 已保存'));
      onSaved();
    } finally {
      setSaving(false);
    }
  };

  const faqCount = faqs.length;
  const quickCount = quickQuestionsText.split('\n').filter((s) => s.trim()).length;

  return (
    <div
      className="border border-slate-200/90 rounded-xl p-3 bg-slate-50/60"
      data-testid={`ecommerce-prechat-faq-${site.siteKey}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <IconHelpCircle size={15} className="text-emerald-600" />
          <span className="text-xs font-medium text-slate-800">{t('聊前表单、快捷提问与自助 FAQ')}</span>
          <span className="text-[11px] text-slate-400">
            {requirePreChat ? t('聊前表单已开') : t('聊前表单关闭')}
            {quickCount > 0 ? ` · ${t('{n} 条快捷提问', { n: quickCount })}` : ''}
            {faqCount > 0 ? ` · ${t('{n} 条 FAQ', { n: faqCount })}` : ''}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="text-xs px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
          data-testid={`ec-prechat-toggle-${site.siteKey}`}
        >
          {open ? t('收起') : t('配置')}
        </button>
      </div>

      {open && (
        <div className="mt-3 pt-3 border-t border-slate-200/80 space-y-4 text-xs">
          {/* 1. Pre-chat Survey */}
          <div className="space-y-2">
            <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
              <input
                type="checkbox"
                checked={requirePreChat}
                onChange={(e) => setRequirePreChat(e.target.checked)}
                data-testid={`ec-prechat-enabled-${site.siteKey}`}
              />
              <span>{t('开启聊前表单（Pre-chat Survey，已登录 JWT 用户自动跳过）')}</span>
            </label>
            {requirePreChat && (
              <div className="pl-5 space-y-2">
                <input
                  className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
                  value={preChatTitle}
                  onChange={(e) => setPreChatTitle(e.target.value)}
                  placeholder={t('表单标题')}
                />
                <div className="space-y-1.5">
                  {preChatFields.map((f, idx) => (
                    <div
                      key={f.key}
                      className="flex items-center gap-2 bg-white border border-slate-200/80 rounded-lg px-2.5 py-1.5"
                    >
                      <span className="font-mono text-[10px] text-slate-400 w-16 truncate">{f.key}</span>
                      <input
                        className="flex-1 border border-slate-200 rounded px-2 py-0.5 text-xs"
                        value={f.label}
                        onChange={(e) =>
                          setPreChatFields((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item)),
                          )
                        }
                      />
                      <label className="flex items-center gap-1 text-[11px] text-slate-600 shrink-0">
                        <input
                          type="checkbox"
                          checked={f.required}
                          onChange={(e) =>
                            setPreChatFields((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, required: e.target.checked } : item)),
                            )
                          }
                        />
                        {t('必填')}
                      </label>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 2. Quick Question Chips */}
          <div className="space-y-1.5">
            <label className="block font-medium text-slate-700">
              {t('开聊快捷提问芯片（每行一条，最多 6 条，访客点击即可发送）')}
            </label>
            <textarea
              rows={3}
              className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
              placeholder={t('例如：\n查询订单物流\n商品尺码 / 规格咨询\n退换货政策')}
              value={quickQuestionsText}
              onChange={(e) => setQuickQuestionsText(e.target.value)}
              data-testid={`ec-quick-questions-${site.siteKey}`}
            />
          </div>

          {/* 3. Self-Service FAQs */}
          <div className="space-y-2">
            <div className="font-medium text-slate-700">{t('自助常见问题（FAQ，减少重复咨询）')}</div>
            {faqs.length > 0 && (
              <div className="space-y-1.5">
                {faqs.map((faq) => (
                  <div
                    key={faq.id}
                    className="bg-white border border-slate-200/80 rounded-lg p-2.5 flex items-start justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-800">{faq.question}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5 whitespace-pre-wrap">{faq.answer}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFaqs((prev) => prev.filter((item) => item.id !== faq.id))}
                      className="text-rose-500 hover:text-rose-700 shrink-0 text-[11px]"
                    >
                      {t('删除')}
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                className="sm:col-span-5 border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
                placeholder={t('问题，例如：多久发货？')}
                value={newFaqQ}
                onChange={(e) => setNewFaqQ(e.target.value)}
                data-testid={`ec-faq-q-${site.siteKey}`}
              />
              <input
                className="sm:col-span-5 border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
                placeholder={t('回答，例如：现货 24 小时内发出，支持顺丰包邮。')}
                value={newFaqA}
                onChange={(e) => setNewFaqA(e.target.value)}
                data-testid={`ec-faq-a-${site.siteKey}`}
              />
              <button
                type="button"
                onClick={addFaq}
                className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-medium"
                data-testid={`ec-faq-add-${site.siteKey}`}
              >
                {t('+ 添加')}
              </button>
            </div>
          </div>

          <div className="pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={() => void save()}
              className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium disabled:opacity-50"
              data-testid={`ec-prechat-save-${site.siteKey}`}
            >
              {saving ? t('保存中…') : t('保存聊前表单与 FAQ')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
