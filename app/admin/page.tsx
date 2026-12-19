'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BASE_PATH, withBase } from '@/lib/base-path';
import { BrandLogo } from '@/components/brand-logo';
import { DEFAULT_AVATAR_URL, PRESET_AVATARS } from '@/lib/avatars';
import { LanguageSwitcher } from '@/components/language-switcher';
import { useI18n } from '@/components/i18n-provider';
import { WidgetAppearanceEditor, type SiteWidgetConfig } from '@/components/widget-appearance-editor';
import { EcommerceConfigEditor } from '@/components/ecommerce-config-editor';
import { AdminProductsTab } from '@/components/admin-products-tab';
import { AdminKbTab } from '@/components/admin-kb-tab';
import { AdminModal } from '@/components/admin-modal';

type Provider = 'dingtalk' | 'wecom' | 'telegram' | 'feishu' | 'slack';

interface ChannelItem {
  id: number;
  name: string;
  provider: Provider;
  receiveMode: 'stream' | 'polling' | 'webhook' | 'outbound_only';
  configMasked: Record<string, string>;
  enabled: boolean;
  runtimeStatus: 'online' | 'connecting' | 'offline' | 'error';
  lastError: string;
  lastHeartbeatAt: string | null;
}

interface SiteItem {
  id: number;
  siteKey: string;
  name: string;
  siteSecret?: string;
  siteSecretMasked: string;
  allowedOrigins: string[];
  contextWebhookUrl: string;
  widgetConfig: SiteWidgetConfig;
  routingMode: 'manual' | 'round_robin' | 'least_busy';
  autoTransferSec: number;
  /** V1.5 · 批次 7：营业时间配置 */
  businessHours?: BusinessHoursConfig;
  isActive: boolean;
  channelBindings: Array<{
    channelId: number;
    notifyOnNew: boolean;
    unreadTimeoutSec: number;
  }>;
}

interface AgentItem {
  id: number;
  username: string;
  displayName: string;
  role: 'owner' | 'admin' | 'agent';
  status: string;
  maxConcurrentChats: number;
  isActive: boolean;
  /** V1.6：头像地址 */
  avatarUrl?: string;
  /** V1.6：是否显示头像 */
  showAvatar?: boolean;
}

interface CannedItem {
  id: number;
  shortcut: string;
  title: string;
  content: string;
  category: string;
}

interface TagItem {
  id: number;
  name: string;
  color: string;
}

type TriggerEvent = 'load' | 'page' | 'exit';

interface TriggerItem {
  id: number;
  siteId: number;
  siteKey: string;
  siteName: string;
  name: string;
  event: TriggerEvent;
  delaySec: number;
  pageMatch: string;
  message: string;
  agentName: string;
  autoOpen: boolean;
  oncePerVisitor: boolean;
  enabled: boolean;
  sortOrder: number;
}

const TRIGGER_EVENT_LABEL: Record<TriggerEvent, string> = {
  load: '进站后延迟',
  page: '指定页面',
  exit: '离开意图（鼠标移向顶部）',
};

const PROVIDER_META: Record<
  Provider,
  {
    label: string;
    defaultMode: ChannelItem['receiveMode'];
    modes: Array<{ value: ChannelItem['receiveMode']; label: string }>;
    fields: Array<{ key: string; label: string; placeholder?: string; secret?: boolean }>;
  }
> = {
  dingtalk: {
    label: '钉钉 (DingTalk)',
    defaultMode: 'stream',
    modes: [
      { value: 'stream', label: 'Stream 长连接（推荐，免公网回调）' },
      { value: 'outbound_only', label: '仅群 Webhook 通知' },
    ],
    fields: [
      { key: 'clientId', label: 'Client ID (AppKey)', placeholder: 'dingxxxxxxxxxxxx' },
      { key: 'clientSecret', label: 'Client Secret (AppSecret)', secret: true },
      { key: 'robotCode', label: 'RobotCode（可选，通常同 Client ID）' },
      { key: 'webhookUrl', label: '群自定义机器人 Webhook（通知用）', placeholder: 'https://oapi.dingtalk.com/robot/send?access_token=...' },
      { key: 'webhookSecret', label: '群机器人加签密钥（SEC 开头，可选）', secret: true },
      { key: 'notifyUserIds', label: '通知接收人 UserID（逗号分隔，可留空；客服在钉钉里带 #单号 回复过一次会自动登记）', placeholder: 'manager1234,staff5678' },
    ],
  },
  wecom: {
    label: '企业微信 (WeCom)',
    defaultMode: 'webhook',
    modes: [
      { value: 'webhook', label: '自建应用加密回调（免 @机器人）' },
      { value: 'outbound_only', label: '仅群 Webhook 通知' },
    ],
    fields: [
      { key: 'corpId', label: 'CorpID（企业 ID）' },
      { key: 'agentId', label: 'AgentID（应用 ID）' },
      { key: 'corpSecret', label: 'CorpSecret（应用密钥）', secret: true },
      { key: 'token', label: '回调 Token（自建应用接收消息）', secret: true },
      { key: 'encodingAesKey', label: '回调 EncodingAESKey（43 位）', secret: true },
      { key: 'toUser', label: '默认接收人（如 @all 或 UserID1|UserID2）', placeholder: '@all' },
      { key: 'webhookUrl', label: '群机器人 Webhook（可选）', placeholder: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...' },
    ],
  },
  telegram: {
    label: 'Telegram Bot',
    defaultMode: 'polling',
    modes: [
      { value: 'polling', label: 'Long Polling 长轮询（推荐，免公网回调）' },
      { value: 'webhook', label: 'HTTP Webhook 回调' },
    ],
    fields: [
      { key: 'botToken', label: 'Bot Token', placeholder: '123456:ABC-DEF...', secret: true },
      { key: 'chatId', label: '通知目标 Chat ID（群或个人）', placeholder: '-100xxxxxxxxxx' },
      { key: 'threadId', label: '默认 Topic Thread ID（可选）' },
      { key: 'apiBaseUrl', label: 'API 反代地址（国内服务器可填反代）', placeholder: 'https://api.telegram.org' },
      { key: 'webhookSecretToken', label: 'Webhook Secret Token（可选）', secret: true },
    ],
  },
  feishu: {
    label: '飞书 / Lark',
    defaultMode: 'webhook',
    modes: [
      { value: 'webhook', label: '事件订阅回调（支持话题回复）' },
      { value: 'outbound_only', label: '仅群 Webhook 通知' },
    ],
    fields: [
      { key: 'domain', label: '平台版本（填 feishu 或 lark）', placeholder: 'feishu' },
      { key: 'appId', label: 'App ID', placeholder: 'cli_xxxxxxxx' },
      { key: 'appSecret', label: 'App Secret', secret: true },
      { key: 'chatId', label: '通知目标 Chat ID (oc_...) 或 Open ID' },
      { key: 'verificationToken', label: '事件校验 Verification Token', secret: true },
      { key: 'encryptKey', label: '事件加密 Encrypt Key（可选）', secret: true },
      { key: 'webhookUrl', label: '群自定义机器人 Webhook（可选）' },
      { key: 'webhookSecret', label: '群机器人签名密钥（可选）', secret: true },
    ],
  },
  slack: {
    label: 'Slack',
    defaultMode: 'stream',
    modes: [
      { value: 'stream', label: 'Socket Mode 长连接（免公网回调）' },
      { value: 'webhook', label: 'Events API HTTP 回调' },
      { value: 'outbound_only', label: '仅 Incoming Webhook 通知' },
    ],
    fields: [
      { key: 'botToken', label: 'Bot User OAuth Token (xoxb-...)', secret: true },
      { key: 'appToken', label: 'App-Level Token (xapp-...，Socket Mode 必填)', secret: true },
      { key: 'channelId', label: '通知频道 Channel ID (C0...)' },
      { key: 'signingSecret', label: 'Signing Secret（Events API 验签用）', secret: true },
      { key: 'webhookUrl', label: 'Incoming Webhook URL（可选）' },
    ],
  },
};

/** V1.5 · 批次 7：营业时间（与服务端 lib/business-hours 的结构保持一致；这里不 import 以免把 db 打进客户端包） */
interface BusinessHoursRange {
  start: string;
  end: string;
}
interface BusinessHoursDay {
  enabled: boolean;
  ranges: BusinessHoursRange[];
}
interface BusinessHoursConfig {
  enabled: boolean;
  timezone: string;
  days: Record<string, BusinessHoursDay>;
}

const WEEKDAYS: Array<[string, string]> = [
  ['mon', '周一'],
  ['tue', '周二'],
  ['wed', '周三'],
  ['thu', '周四'],
  ['fri', '周五'],
  ['sat', '周六'],
  ['sun', '周日'],
];

function normalizeBusinessHours(raw: BusinessHoursConfig | undefined | null): BusinessHoursConfig {
  const days: Record<string, BusinessHoursDay> = {};
  for (const [key] of WEEKDAYS) {
    const d = raw?.days?.[key];
    const ranges = Array.isArray(d?.ranges)
      ? d!.ranges
          .filter((r) => r && typeof r.start === 'string' && typeof r.end === 'string')
          .map((r) => ({ start: r.start, end: r.end }))
      : [];
    days[key] = { enabled: Boolean(d?.enabled) && ranges.length > 0, ranges };
  }
  return {
    enabled: Boolean(raw?.enabled),
    timezone: raw?.timezone || 'Asia/Shanghai',
    days,
  };
}

function BusinessHoursEditor({
  site,
  notify,
  onSaved,
}: {
  site: SiteItem;
  notify: (msg: string) => void;
  onSaved: () => void;
}) {
  const { t, tApi, locale } = useI18n();
  const [cfg, setCfg] = useState<BusinessHoursConfig>(() => normalizeBusinessHours(site.businessHours));
  const [saving, setSaving] = useState(false);
  const raw = JSON.stringify(site.businessHours ?? null);
  useEffect(() => {
    setCfg(normalizeBusinessHours(JSON.parse(raw) as BusinessHoursConfig | null));
  }, [site.id, raw]);

  const setDay = (key: string, patch: Partial<BusinessHoursDay>) => {
    setCfg((prev) => ({
      ...prev,
      days: { ...prev.days, [key]: { ...prev.days[key], ...patch } },
    }));
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/sites/${site.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ businessHours: cfg }),
      });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!j?.ok) {
        notify(j?.error ? tApi(j.error) : t('保存营业时间失败'));
        return;
      }
      notify(cfg.enabled ? t('营业时间已更新（非营业时间将自动转离线留言）') : t('已关闭营业时间限制'));
      onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/60" data-testid={`business-hours-${site.siteKey}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="text-xs font-medium text-slate-700">{t('营业时间（V1.5 离线留言）')}</div>
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={cfg.enabled}
            onChange={(e) => setCfg((p) => ({ ...p, enabled: e.target.checked }))}
            data-testid={`bh-enabled-${site.siteKey}`}
          />
          {t('启用营业时间')}
        </label>
      </div>
      <div className="mb-2">
        <label className="block text-[11px] text-slate-500 mb-1">{t('时区（IANA，如 Asia/Shanghai）')}</label>
        <input
          className="w-full sm:w-56 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white font-mono"
          value={cfg.timezone}
          onChange={(e) => setCfg((p) => ({ ...p, timezone: e.target.value }))}
          data-testid={`bh-timezone-${site.siteKey}`}
        />
      </div>
      <div className="space-y-1">
        {WEEKDAYS.map(([key, label]) => {
          const day = cfg.days[key];
          const first = day.ranges[0] ?? { start: '09:00', end: '18:00' };
          return (
            <div key={key} className="flex items-center gap-2 text-xs">
              <label className="flex items-center gap-1.5 w-20 shrink-0">
                <input
                  type="checkbox"
                  checked={day.enabled}
                  onChange={(e) =>
                    setDay(key, {
                      enabled: e.target.checked,
                      ranges: e.target.checked && day.ranges.length === 0 ? [{ start: '09:00', end: '18:00' }] : day.ranges,
                    })
                  }
                  data-testid={`bh-day-${key}-${site.siteKey}`}
                />
                <span className="text-slate-700">{t(label)}</span>
              </label>
              <input
                type="time"
                value={first.start}
                disabled={!day.enabled}
                onChange={(e) => {
                  const rest = day.ranges.slice(1);
                  setDay(key, { ranges: [{ start: e.target.value, end: first.end }, ...rest] });
                }}
                className="border border-slate-200 rounded-lg px-2 py-1 text-xs bg-white disabled:opacity-40"
                data-testid={`bh-start-${key}-${site.siteKey}`}
              />
              <span className="text-slate-400">—</span>
              <input
                type="time"
                value={first.end}
                disabled={!day.enabled}
                onChange={(e) => {
                  const rest = day.ranges.slice(1);
                  setDay(key, { ranges: [{ start: first.start, end: e.target.value }, ...rest] });
                }}
                className="border border-slate-200 rounded-lg px-2 py-1 text-xs bg-white disabled:opacity-40"
                data-testid={`bh-end-${key}-${site.siteKey}`}
              />
              {day.ranges.length > 1 && (
                <span className="text-[11px] text-slate-400">{t('另有 {n} 个时段（保留不变）', { n: day.ranges.length - 1 })}</span>
              )}
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-between gap-2 mt-2">
        <div className="text-[11px] text-slate-500">
          {t('启用后，营业时间外的访客消息会自动转成离线留言并生成工单，IM 通道立即收到「【离线留言】」通知。')}
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => void save()}
          className="shrink-0 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs disabled:opacity-50"
          data-testid={`bh-save-${site.siteKey}`}
        >
          {saving ? t('保存中…') : t('保存营业时间')}
        </button>
      </div>
    </div>
  );
}

type SiteDetailTab = 'overview' | 'widget' | 'prechat' | 'hours' | 'embed';

function SiteDetailPanel({
  site,
  channels,
  notify,
  onSaved,
  publicBase,
  revealedSecret,
  onRevealSecret,
  toggleChannel,
  updateRouting,
}: {
  site: SiteItem;
  channels: ChannelItem[];
  notify: (msg: string) => void;
  onSaved: () => void;
  publicBase: string;
  revealedSecret?: string;
  onRevealSecret: (secret: string) => void;
  toggleChannel: (site: SiteItem, channelId: number) => Promise<void>;
  updateRouting: (
    site: SiteItem,
    patch: { routingMode?: SiteItem['routingMode']; autoTransferSec?: number },
  ) => Promise<void>;
}) {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<SiteDetailTab>('overview');
  const embedSnippet = `<script src="${publicBase}/widget.js" data-site="${site.siteKey}" data-color="${site.widgetConfig.primaryColor}" defer></script>`;
  const tabs: Array<[SiteDetailTab, string]> = [
    ['overview', t('基本信息')],
    ['widget', t('挂件外观')],
    ['prechat', t('聊前表单与 FAQ')],
    ['hours', t('营业时间')],
    ['embed', t('接入代码')],
  ];

  const revealSecret = async () => {
    const r = await fetch(`/api/admin/sites/${site.id}?reveal=1`);
    const j = (await r.json()) as { ok: boolean; data?: { site: SiteItem } };
    if (j.ok && j.data?.site.siteSecret) {
      onRevealSecret(j.data.site.siteSecret);
      setActiveTab('overview');
    }
  };

  const removeSite = async () => {
    if (!confirm(t('确定删除站点「{name}」？', { name: site.name }))) return;
    await fetch(`/api/admin/sites/${site.id}`, { method: 'DELETE' });
    onSaved();
  };

  return (
    <div
      className="bg-white rounded-2xl border border-slate-200 shadow-2xs"
      data-testid={`site-card-${site.siteKey}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="w-3 h-3 rounded-full"
            style={{ backgroundColor: site.widgetConfig.primaryColor }}
          />
          <span className="font-semibold text-slate-900">{site.name}</span>
          <span className="text-xs font-mono bg-slate-100 px-2 py-0.5 rounded">{site.siteKey}</span>
          {!site.isActive && (
            <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">
              {t('已停用')}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Link
            href={`/chat?site=${site.siteKey}`}
            target="_blank"
            className="px-2.5 py-1 rounded-lg border border-blue-200 text-blue-600 hover:bg-blue-50"
          >
            {t('预览聊天页')}
          </Link>
          <button
            type="button"
            onClick={() => void revealSecret()}
            className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50"
          >
            {t('查看密钥')}
          </button>
          <button
            type="button"
            onClick={() => void removeSite()}
            className="px-2.5 py-1 rounded-lg text-red-600 hover:bg-red-50"
          >
            {t('删除')}
          </button>
        </div>
      </div>

      <div className="border-t border-slate-100 px-4 py-2">
        <div
          className="flex flex-wrap gap-1"
          role="tablist"
          aria-label={t('站点详情')}
          data-testid={`site-tabs-${site.siteKey}`}
        >
          {tabs.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={activeTab === key}
              onClick={() => setActiveTab(key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                activeTab === key
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
              data-testid={`site-tab-${site.siteKey}-${key}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="border-t border-slate-100 p-4" role="tabpanel">
        {activeTab === 'overview' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-xs text-slate-600 space-y-1">
              <div>
                {t('Site Secret（JWT & Webhook 签名）：')}
                <code className="bg-slate-100 px-1.5 py-0.5 rounded ml-1">
                  {revealedSecret || site.siteSecretMasked}
                </code>
              </div>
              {site.contextWebhookUrl && (
                <div>
                  {t('Context Webhook：')}
                  <code className="bg-slate-100 px-1.5 py-0.5 rounded">{site.contextWebhookUrl}</code>
                </div>
              )}
            </div>

            <div>
              <div className="text-xs font-medium text-slate-600 mb-1">
                {t('已绑定的 IM 通道（点击切换）：')}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {channels.map((ch) => {
                  const bound = site.channelBindings.some((b) => b.channelId === ch.id);
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => void toggleChannel(site, ch.id)}
                      className={`text-xs px-2.5 py-1 rounded-full border ${
                        bound
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {bound ? '✓ ' : '+ '}
                      {ch.name} ({ch.provider})
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/60">
              <div className="text-xs font-medium text-slate-700 mb-2">
                {t('会话分配策略（V1.5 智能分配）')}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                <div className="sm:col-span-6">
                  <label className="block text-[11px] text-slate-500 mb-1">
                    {t('分配方式')}
                  </label>
                  <select
                    className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                    value={site.routingMode || 'manual'}
                    onChange={(e) =>
                      void updateRouting(site, {
                        routingMode: e.target.value as SiteItem['routingMode'],
                      })
                    }
                  >
                    <option value="manual">{t('手动接单（客服自己抢）')}</option>
                    <option value="round_robin">{t('轮询分配（按上次接单时间）')}</option>
                    <option value="least_busy">{t('空闲优先（谁最闲给谁）')}</option>
                  </select>
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-[11px] text-slate-500 mb-1">
                    {t('无响应自动转接（秒，0=关闭）')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={86400}
                    defaultValue={site.autoTransferSec ?? 120}
                    onBlur={(e) => {
                      const v = Math.max(0, Number(e.target.value) || 0);
                      if (v !== (site.autoTransferSec ?? 120)) {
                        void updateRouting(site, { autoTransferSec: v });
                      }
                    }}
                    className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                  />
                </div>
                <div className="sm:col-span-2 text-[11px] text-slate-500">
                  {site.routingMode === 'manual'
                    ? t('需人工接单')
                    : t('访客发消息即自动分配')}
                </div>
              </div>
              <div className="text-[11px] text-slate-500 mt-2">
                {t(
                  '仅「在线」且未超接待上限的客服参与分配；客服离线或超时未首响的会话会自动转给其他在线客服（最多自动流转 3 次），都不可用时退回队列并给访客显示排队位次。',
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'widget' && (
          <WidgetAppearanceEditor
            site={site}
            notify={notify}
            onSaved={onSaved}
            defaultOpen
          />
        )}

        {activeTab === 'prechat' && (
          <EcommerceConfigEditor
            site={site}
            notify={notify}
            onSaved={onSaved}
            defaultOpen
          />
        )}

        {activeTab === 'hours' && (
          <BusinessHoursEditor site={site} notify={notify} onSaved={onSaved} />
        )}

        {activeTab === 'embed' && (
          <div className="space-y-4">
            <div>
              <div className="text-xs font-medium text-slate-600 mb-2">
                {t('悬浮窗嵌入代码')}
              </div>
              <div className="bg-slate-900 text-slate-100 rounded-xl p-3 text-[11px] font-mono overflow-x-auto flex items-center justify-between gap-2">
                <code>{embedSnippet}</code>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(embedSnippet);
                    notify(t('已复制悬浮窗嵌入代码'));
                  }}
                  className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 text-white shrink-0"
                >
                  {t('复制')}
                </button>
              </div>
            </div>

            <details className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs">
              <summary className="cursor-pointer font-medium text-slate-700 select-none">
                {t('独立站 / 电商 JS SDK 接入示例（同步购物车、浏览商品与成交转化）')}
              </summary>
              <pre className="mt-2 bg-slate-900 text-slate-100 rounded-lg p-3 text-[11px] font-mono overflow-x-auto leading-relaxed">
{`// 1. 商品详情页上报当前浏览商品
window.WaaChat?.setProduct({ title: '无线耳机 Pro', price: 299, currency: 'CNY', url: location.href });

// 2. 购物车变更时同步到客服工作台右栏
window.WaaChat?.setCart({ items: [{ title: '无线耳机 Pro', price: 299, qty: 1 }], total: 299, currency: 'CNY' });

// 3. 支付成功页上报转化订单（自动归因近 7 天客服辅助成交）
window.WaaChat?.trackGoal({ name: 'purchase', orderId: 'ORD-1001', amount: 299, currency: 'CNY' });`}
              </pre>
            </details>
          </div>
        )}
      </div>
    </div>
  );
}

export default function AdminPage() {
  const router = useRouter();
  const { t, tApi, locale } = useI18n();
  /** 触发器列表的 map 回调参数名是 t，会遮蔽上面的翻译函数，这里另留一个别名 */
  const translate = t;
  const [tab, setTab] = useState<'sites' | 'channels' | 'agents' | 'canned' | 'triggers' | 'products' | 'kb'>('channels');
  const [productCount, setProductCount] = useState<number>(0);
  const [sites, setSites] = useState<SiteItem[]>([]);
  const [channels, setChannels] = useState<ChannelItem[]>([]);
  const [agents, setAgents] = useState<AgentItem[]>([]);
  /** V1.7：当前展开头像选择器的客服 id（null = 都收起） */
  const [avatarPicker, setAvatarPicker] = useState<number | null>(null);
  /** V1.9：正在编辑显示昵称的客服 id（含超级管理员 owner） */
  const [editingAgentId, setEditingAgentId] = useState<number | null>(null);
  const [editingAgentName, setEditingAgentName] = useState('');
  const [canned, setCanned] = useState<CannedItem[]>([]);
  const [tags, setTags] = useState<TagItem[]>([]);
  const [triggers, setTriggers] = useState<TriggerItem[]>([]);
  const [toast, setToast] = useState('');
  const [channelModalOpen, setChannelModalOpen] = useState(false);
  const [siteModalOpen, setSiteModalOpen] = useState(false);
  const [agentModalOpen, setAgentModalOpen] = useState(false);
  const [cannedModalOpen, setCannedModalOpen] = useState(false);
  const [tagModalOpen, setTagModalOpen] = useState(false);
  const [triggerModalOpen, setTriggerModalOpen] = useState(false);

  // Channel Form
  const [chProvider, setChProvider] = useState<Provider>('dingtalk');
  const [chName, setChName] = useState('');
  const [chMode, setChMode] = useState<ChannelItem['receiveMode']>('stream');
  const [chConfig, setChConfig] = useState<Record<string, string>>({});

  // Site Form
  const [siteKey, setSiteKey] = useState('');
  const [siteName, setSiteName] = useState('');
  const [siteColor, setSiteColor] = useState('#2563eb');
  const [siteWebhook, setSiteWebhook] = useState('');
  const [siteOrigins, setSiteOrigins] = useState('*');
  const [siteChannelIds, setSiteChannelIds] = useState<number[]>([]);
  const [siteRoutingMode, setSiteRoutingMode] = useState<'manual' | 'round_robin' | 'least_busy'>('manual');
  const [siteAutoTransfer, setSiteAutoTransfer] = useState(120);
  const [revealedSecrets, setRevealedSecrets] = useState<Record<number, string>>({});

  // Agent Form
  const [agUser, setAgUser] = useState('');
  const [agName, setAgName] = useState('');
  const [agPass, setAgPass] = useState('');
  const [agRole, setAgRole] = useState<'admin' | 'agent'>('agent');
  const [agMax, setAgMax] = useState('10');

  // Canned / Tag Form
  const [crShortcut, setCrShortcut] = useState('');
  const [crTitle, setCrTitle] = useState('');
  const [crContent, setCrContent] = useState('');
  const [tagName, setTagName] = useState('');
  const [tagColor, setTagColor] = useState('#2563eb');

  // Trigger Form（自动问候与触发器）
  const [tgSiteId, setTgSiteId] = useState<number>(0);
  const [tgName, setTgName] = useState('');
  const [tgEvent, setTgEvent] = useState<TriggerEvent>('load');
  const [tgDelay, setTgDelay] = useState(3);
  const [tgPageMatch, setTgPageMatch] = useState('');
  const [tgMessage, setTgMessage] = useState('');
  const [tgAgentName, setTgAgentName] = useState('');
  const [tgAutoOpen, setTgAutoOpen] = useState(false);
  const [tgOnce, setTgOnce] = useState(true);
  /** 正在编辑的触发器 id（null = 新建） */
  const [tgEditingId, setTgEditingId] = useState<number | null>(null);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4000);
  };

  const loadAll = useCallback(async () => {
    const meRes = await fetch('/api/auth/me');
    const meJson = (await meRes.json()) as {
      ok: boolean;
      data?: { agent: { role: string } | null; needsSetup: boolean };
    };
    if (meJson.data?.needsSetup) {
      router.push('/setup');
      return;
    }
    if (!meJson.data?.agent) {
      router.push('/login');
      return;
    }
    if (meJson.data.agent.role === 'agent') {
      router.push('/desk');
      return;
    }

    const [sRes, cRes, aRes, crRes, tRes, tgRes] = await Promise.all([
      fetch('/api/admin/sites'),
      fetch('/api/admin/channels'),
      fetch('/api/admin/agents'),
      fetch('/api/admin/canned-responses'),
      fetch('/api/admin/tags'),
      fetch('/api/admin/triggers'),
    ]);
    const [sJ, cJ, aJ, crJ, tJ, tgJ] = await Promise.all([
      sRes.json(),
      cRes.json(),
      aRes.json(),
      crRes.json(),
      tRes.json(),
      tgRes.json(),
    ]);
    if (sJ.ok) setSites(sJ.data.sites);
    if (cJ.ok) setChannels(cJ.data.channels);
    if (aJ.ok) setAgents(aJ.data.agents);
    if (crJ.ok) setCanned(crJ.data.items);
    if (tJ.ok) setTags(tJ.data.tags);
    if (tgJ.ok) setTriggers(tgJ.data.items);
  }, [router]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // 站点列表加载完默认选中第一个（触发器表单用）
  useEffect(() => {
    if (!tgSiteId && sites.length > 0) setTgSiteId(sites[0].id);
  }, [sites, tgSiteId]);

  const resetTriggerForm = () => {
    setTgEditingId(null);
    setTgName('');
    setTgEvent('load');
    setTgDelay(3);
    setTgPageMatch('');
    setTgMessage('');
    setTgAgentName('');
    setTgAutoOpen(false);
    setTgOnce(true);
  };

  const closeTriggerModal = () => {
    setTriggerModalOpen(false);
    resetTriggerForm();
  };

  const openNewTriggerModal = () => {
    resetTriggerForm();
    setTriggerModalOpen(true);
  };

  const saveTrigger = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      siteId: tgSiteId,
      name: tgName,
      event: tgEvent,
      delaySec: tgDelay,
      pageMatch: tgPageMatch,
      message: tgMessage,
      agentName: tgAgentName,
      autoOpen: tgAutoOpen,
      oncePerVisitor: tgOnce,
    };
    const res = await fetch(tgEditingId ? `/api/admin/triggers/${tgEditingId}` : '/api/admin/triggers', {
      method: tgEditingId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const j = (await res.json()) as { ok: boolean; error?: string };
    if (!j.ok) return notify(j.error ? tApi(j.error) : t('保存失败'));
    notify(tgEditingId ? t('触发器已更新') : t('触发器已创建'));
    closeTriggerModal();
    void loadAll();
  };

  const patchTrigger = async (id: number, patch: Partial<TriggerItem>) => {
    const res = await fetch(`/api/admin/triggers/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const j = (await res.json()) as { ok: boolean; error?: string };
    if (!j.ok) return notify(j.error ? tApi(j.error) : t('操作失败'));
    void loadAll();
  };

  const startEditTrigger = (t: TriggerItem) => {
    setTriggerModalOpen(true);
    setTgEditingId(t.id);
    setTgSiteId(t.siteId);
    setTgName(t.name);
    setTgEvent(t.event);
    setTgDelay(t.delaySec);
    setTgPageMatch(t.pageMatch);
    setTgMessage(t.message);
    setTgAgentName(t.agentName);
    setTgAutoOpen(t.autoOpen);
    setTgOnce(t.oncePerVisitor);
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:3003';
  /** 公开根地址（子路径部署时带 basePath，如 https://www.waayun.com/kf） */
  const publicBase = origin + BASE_PATH;

  const createChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/admin/channels', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: chName || PROVIDER_META[chProvider].label,
        provider: chProvider,
        receiveMode: chMode,
        config: chConfig,
        enabled: true,
      }),
    });
    const j = (await res.json()) as { ok: boolean; error?: string };
    if (!j.ok) return notify(j.error ? tApi(j.error) : t('创建失败'));
    setChName('');
    setChConfig({});
    setChannelModalOpen(false);
    notify(t('IM 通道已创建并热加载到连接池'));
    void loadAll();
  };

  const createSite = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/admin/sites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        siteKey,
        name: siteName,
        allowedOrigins: siteOrigins.split('\n').map((s) => s.trim()).filter(Boolean),
        contextWebhookUrl: siteWebhook,
        widgetConfig: { primaryColor: siteColor },
        routingMode: siteRoutingMode,
        autoTransferSec: siteAutoTransfer,
        channelBindings: siteChannelIds.map((channelId) => ({
          channelId,
          notifyOnNew: true,
          unreadTimeoutSec: 30,
          extraConfig: {},
        })),
      }),
    });
    const j = (await res.json()) as { ok: boolean; data?: { site: SiteItem }; error?: string };
    if (!j.ok) return notify(j.error ? tApi(j.error) : t('创建站点失败'));
    if (j.data?.site.siteSecret) {
      setRevealedSecrets((prev) => ({ ...prev, [j.data!.site.id]: j.data!.site.siteSecret! }));
    }
    setSiteKey('');
    setSiteName('');
    setSiteWebhook('');
    setSiteChannelIds([]);
    setSiteModalOpen(false);
    notify(t('站点已创建'));
    void loadAll();
  };

  const updateSiteRouting = async (
    site: SiteItem,
    patch: { routingMode?: SiteItem['routingMode']; autoTransferSec?: number },
  ) => {
    const res = await fetch(`/api/admin/sites/${site.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const j = (await res.json()) as { ok: boolean; error?: string };
    if (!j.ok) return notify(j.error ? tApi(j.error) : t('更新分配策略失败'));
    notify(t('分配策略已更新，已对当前排队会话生效'));
    void loadAll();
  };

  const toggleSiteChannel = async (site: SiteItem, channelId: number) => {
    const exists = site.channelBindings.some((b) => b.channelId === channelId);
    const next = exists
      ? site.channelBindings.filter((b) => b.channelId !== channelId)
      : [...site.channelBindings, { channelId, notifyOnNew: true, unreadTimeoutSec: 30 }];
    await fetch(`/api/admin/sites/${site.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channelBindings: next }),
    });
    notify(t('已更新站点绑定的 IM 通道'));
    void loadAll();
  };

  /** V1.6：通用 PATCH 客服属性（头像 / 显示头像开关等） */
  const patchAgent = async (id: number, patch: Record<string, unknown>, okMsg: string): Promise<boolean> => {
    const res = await fetch(`/api/admin/agents/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const j = (await res.json()) as { ok: boolean; error?: string };
    if (!j.ok) {
      notify(j.error ? tApi(j.error) : t('更新失败'));
      return false;
    }
    notify(t(okMsg));
    void loadAll();
    return true;
  };

  /** V1.9：修改客服显示昵称（owner 超级管理员同样可改） */
  const saveAgentDisplayName = async (id: number) => {
    const name = editingAgentName.trim();
    if (!name) {
      notify(t('客服昵称不能为空'));
      return;
    }
    const ok = await patchAgent(id, { displayName: name }, '客服昵称已更新');
    if (ok) {
      setEditingAgentId(null);
      setEditingAgentName('');
    }
  };

  /** V1.6：上传客服头像（走后台专用上传接口，需要管理员登录） */
  const uploadAgentAvatar = async (agentId: number, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('kind', 'avatar');
    const up = await fetch('/api/admin/upload', { method: 'POST', body: fd });
    const uj = (await up.json()) as { ok: boolean; error?: string; data?: { url?: string } };
    if (!uj.ok || !uj.data?.url) return notify(uj.error ? tApi(uj.error) : t('头像上传失败'));
    await patchAgent(agentId, { avatarUrl: uj.data.url }, '头像已更新');
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="h-14 bg-white/95 backdrop-blur border-b border-slate-200/90 px-6 flex items-center justify-between sticky top-0 z-30 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex items-center gap-3">
          <BrandLogo size={28} className="rounded-lg" />
          <span className="font-bold text-sm text-slate-900 tracking-tight">{t('WaaChat 独立管理后台')}</span>
          <span className="hidden sm:inline text-xs text-slate-400 border-l border-slate-200 pl-3">
            {t('多站点 · 5 大 IM 通道池 · 开源可迁移')}
          </span>
        </div>
        <div className="flex items-center gap-2.5 text-xs">
          <LanguageSwitcher />
          <Link
            href="/admin/reports"
            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200/80 text-slate-700 font-medium transition-colors"
          >
            {t('数据报表')}
          </Link>
          <Link
            href="/desk"
            className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium shadow-xs transition-colors"
          >
            {t('进入客服工作台')}
          </Link>
        </div>
      </header>

      {toast && (
        <div className="fixed top-16 right-6 z-50 bg-slate-900 text-white text-xs px-4 py-2.5 rounded-xl shadow-lg waa-fade-up">
          {toast}
        </div>
      )}

      <div className="max-w-6xl mx-auto p-6" data-testid="admin-content">
        <div className="flex flex-wrap gap-1.5 mb-6 bg-white p-1.5 rounded-xl border border-slate-200/90 shadow-2xs w-fit">
          {(
            [
              ['channels', t('IM 通道池 ({n})', { n: channels.length })],
              ['sites', t('接入站点 ({n})', { n: sites.length })],
              ['agents', t('客服账号 ({n})', { n: agents.length })],
              ['canned', t('快捷话术与标签')],
              ['triggers', t('自动问候与触发器 ({n})', { n: triggers.length })],
              ['products', productCount > 0 ? t('商品卡片库 ({n})', { n: productCount }) : t('商品卡片库')],
              ['kb', t('知识库问答')],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`px-3.5 py-1.5 rounded-lg text-sm font-medium transition-all ${
                tab === k
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Tab 1: IM Channels */}
        {tab === 'channels' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">
                {t('IM 通道池 ({n})', { n: channels.length })}
              </h2>
              <button
                type="button"
                onClick={() => setChannelModalOpen(true)}
                className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
                data-testid="open-channel-modal"
              >
                + {t('添加 IM 通道')}
              </button>
            </div>

            {channelModalOpen && (
              <AdminModal
                title={t('新增 IM 机器人通道')}
                onClose={() => setChannelModalOpen(false)}
                size="lg"
                testId="channel-modal"
              >
                <form onSubmit={createChannel} className="space-y-3 text-sm">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">{t('IM 平台')}</label>
                  <select
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                    value={chProvider}
                    onChange={(e) => {
                      const p = e.target.value as Provider;
                      setChProvider(p);
                      setChMode(PROVIDER_META[p].defaultMode);
                      setChConfig({});
                    }}
                  >
                    {(Object.keys(PROVIDER_META) as Provider[]).map((p) => (
                      <option key={p} value={p}>
                        {t(PROVIDER_META[p].label)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">{t('通道名称')}</label>
                  <input
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                    placeholder={t('例如：主客服钉钉群 / 海外TG群')}
                    value={chName}
                    onChange={(e) => setChName(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">{t('接收模式')}</label>
                  <select
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                    value={chMode}
                    onChange={(e) => setChMode(e.target.value as ChannelItem['receiveMode'])}
                  >
                    {PROVIDER_META[chProvider].modes.map((m) => (
                      <option key={m.value} value={m.value}>
                        {t(m.label)}
                      </option>
                    ))}
                  </select>
                </div>

                {PROVIDER_META[chProvider].fields.map((f) => (
                  <div key={f.key}>
                    <label className="block text-xs font-medium text-slate-600 mb-1">{t(f.label)}</label>
                    <input
                      type={f.secret ? 'password' : 'text'}
                      className="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono"
                      placeholder={f.placeholder ? t(f.placeholder) : ''}
                      value={chConfig[f.key] || ''}
                      onChange={(e) => setChConfig((prev) => ({ ...prev, [f.key]: e.target.value }))}
                    />
                  </div>
                ))}

                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-medium text-sm"
                >
                  {t('保存并热启动通道')}
                </button>
                </form>
              </AdminModal>
            )}

            <div className="space-y-3">
              {channels.length === 0 && (
                <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-400">
                  {t('暂无 IM 通道，点击上方按钮添加（支持钉钉、企业微信、Telegram、飞书、Slack）')}
                </div>
              )}
              {channels.map((ch) => (
                <div key={ch.id} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900">{ch.name}</span>
                      <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                        {t(PROVIDER_META[ch.provider].label)}
                      </span>
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full ${
                          ch.runtimeStatus === 'online'
                            ? 'bg-emerald-50 text-emerald-700'
                            : ch.runtimeStatus === 'error'
                              ? 'bg-red-50 text-red-700'
                              : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        ● {ch.runtimeStatus}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs">
                      <button
                        onClick={async () => {
                          const r = await fetch(`/api/admin/channels/${ch.id}/test`, { method: 'POST' });
                          const j = (await r.json()) as { ok: boolean; data?: { ok: boolean; detail: string }; error?: string };
                          notify(j.data?.detail ? tApi(j.data.detail) : j.error ? tApi(j.error) : t('测试完成'));
                        }}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50"
                      >
                        {t('测试推送')}
                      </button>
                      <button
                        onClick={async () => {
                          await fetch(`/api/admin/channels/${ch.id}/reconnect`, { method: 'POST' });
                          notify(t('已触发热重连'));
                          setTimeout(() => void loadAll(), 1500);
                        }}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50"
                      >
                        {t('热重连')}
                      </button>
                      <button
                        onClick={async () => {
                          await fetch(`/api/admin/channels/${ch.id}`, {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ enabled: !ch.enabled }),
                          });
                          void loadAll();
                        }}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50"
                      >
                        {ch.enabled ? t('停用') : t('启用')}
                      </button>
                      <button
                        onClick={async () => {
                          if (!confirm(t('确定删除通道「{name}」？', { name: ch.name }))) return;
                          await fetch(`/api/admin/channels/${ch.id}`, { method: 'DELETE' });
                          void loadAll();
                        }}
                        className="px-2.5 py-1 rounded-lg text-red-600 hover:bg-red-50"
                      >
                        {t('删除')}
                      </button>
                    </div>
                  </div>
                  {ch.lastError && <div className="text-xs text-red-600 bg-red-50 px-3 py-1.5 rounded-lg">{tApi(ch.lastError)}</div>}
                  <div className="text-xs text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
                    <span>{t('模式：{mode}', { mode: ch.receiveMode })}</span>
                    {ch.lastHeartbeatAt && <span>{t('最后心跳：{time}', { time: ch.lastHeartbeatAt })}</span>}
                    {ch.receiveMode === 'webhook' && (
                      <span className="font-mono text-blue-600">
                        {t('回调地址：{url}', { url: `${publicBase}/api/webhooks/${ch.provider}/${ch.id}` })}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tab 2: Sites */}
        {tab === 'sites' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">
                {t('接入站点 ({n})', { n: sites.length })}
              </h2>
              <button
                type="button"
                onClick={() => setSiteModalOpen(true)}
                className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
                data-testid="open-site-modal"
              >
                + {t('添加站点')}
              </button>
            </div>

            {siteModalOpen && (
              <AdminModal
                title={t('新增接入站点')}
                onClose={() => setSiteModalOpen(false)}
                size="lg"
                testId="site-modal"
              >
                <form onSubmit={createSite} className="space-y-3 text-sm">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">{t('站点标识 (siteKey)')}</label>
                  <input
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm font-mono"
                    placeholder={t('例如：waayun / crh8')}
                    value={siteKey}
                    onChange={(e) => setSiteKey(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">{t('站点显示名称')}</label>
                  <input
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                    placeholder={t('例如：蛙云手机')}
                    value={siteName}
                    onChange={(e) => setSiteName(e.target.value)}
                    required
                  />
                </div>
                <div className="flex items-center gap-3">
                  <div className="flex-1">
                    <label className="block text-xs font-medium text-slate-600 mb-1">{t('主题色')}</label>
                    <input
                      type="color"
                      className="h-9 w-full border border-slate-200 rounded-lg p-1"
                      value={siteColor}
                      onChange={(e) => setSiteColor(e.target.value)}
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">{t('业务上下文 Webhook URL（可选）')}</label>
                  <input
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono"
                    placeholder="https://www.waayun.com/api/support/waachat-context"
                    value={siteWebhook}
                    onChange={(e) => setSiteWebhook(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">{t('允许嵌入域名（每行一个，* 为不限）')}</label>
                  <textarea
                    rows={2}
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono"
                    value={siteOrigins}
                    onChange={(e) => setSiteOrigins(e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">{t('会话分配方式')}</label>
                    <select
                      className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                      value={siteRoutingMode}
                      onChange={(e) => setSiteRoutingMode(e.target.value as SiteItem['routingMode'])}
                    >
                      <option value="manual">{t('手动接单（客服自己抢）')}</option>
                      <option value="round_robin">{t('轮询分配（按上次接单时间）')}</option>
                      <option value="least_busy">{t('空闲优先（谁最闲给谁）')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">{t('接单后无响应自动转接（秒，0=关闭）')}</label>
                    <input
                      type="number"
                      min={0}
                      max={86400}
                      className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                      value={siteAutoTransfer}
                      onChange={(e) => setSiteAutoTransfer(Math.max(0, Number(e.target.value) || 0))}
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">{t('绑定 IM 通道（支持多选 / 多站共用）')}</label>
                  <div className="space-y-1.5 max-h-32 overflow-y-auto border border-slate-200 rounded-lg p-2">
                    {channels.map((ch) => (
                      <label key={ch.id} className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={siteChannelIds.includes(ch.id)}
                          onChange={(e) =>
                            setSiteChannelIds((prev) =>
                              e.target.checked ? [...prev, ch.id] : prev.filter((x) => x !== ch.id),
                            )
                          }
                        />
                        <span>
                          {ch.name} ({ch.provider})
                        </span>
                      </label>
                    ))}
                    {channels.length === 0 && <div className="text-xs text-slate-400">{t('请先在「IM 通道池」添加通道')}</div>}
                  </div>
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-medium text-sm"
                >
                  {t('创建站点并生成接入密钥')}
                </button>
                </form>
              </AdminModal>
            )}

            <div className="space-y-4">
              {sites.length === 0 && (
                <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-400">
                  {t('暂无接入站点，点击上方按钮添加站点。')}
                </div>
              )}
              {sites.map((s) => (
                <SiteDetailPanel
                  key={s.id}
                  site={s}
                  channels={channels}
                  notify={notify}
                  onSaved={() => void loadAll()}
                  publicBase={publicBase}
                  revealedSecret={revealedSecrets[s.id]}
                  onRevealSecret={(secret) =>
                    setRevealedSecrets((prev) => ({ ...prev, [s.id]: secret }))
                  }
                  toggleChannel={toggleSiteChannel}
                  updateRouting={updateSiteRouting}
                />
              ))}
            </div>
          </div>
        )}

        {/* Tab 3: Agents */}
        {tab === 'agents' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">
                {t('客服账号 ({n})', { n: agents.length })}
              </h2>
              <button
                type="button"
                onClick={() => setAgentModalOpen(true)}
                className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
                data-testid="open-agent-modal"
              >
                + {t('添加客服')}
              </button>
            </div>

            {agentModalOpen && (
              <AdminModal
                title={t('新增客服 / 管理员')}
                onClose={() => setAgentModalOpen(false)}
                testId="agent-modal"
              >
                <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const r = await fetch('/api/admin/agents', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      username: agUser,
                      displayName: agName,
                      password: agPass,
                      role: agRole,
                      maxConcurrentChats: Math.max(1, Math.min(100, Number(agMax) || 10)),
                    }),
                  });
                  const j = (await r.json()) as { ok: boolean; error?: string };
                  if (!j.ok) return notify(j.error ? tApi(j.error) : t('创建失败'));
                  setAgUser('');
                  setAgName('');
                  setAgPass('');
                  setAgentModalOpen(false);
                  notify(t('客服账号已创建'));
                  void loadAll();
                }}
                className="space-y-3 text-sm"
              >
                <input
                  className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                  placeholder={t('登录用户名')}
                  value={agUser}
                  onChange={(e) => setAgUser(e.target.value)}
                  required
                />
                <input
                  className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                  placeholder={t('客服昵称')}
                  value={agName}
                  onChange={(e) => setAgName(e.target.value)}
                  required
                />
                <input
                  type="password"
                  className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                  placeholder={t('登录密码（至少 6 位）')}
                  value={agPass}
                  onChange={(e) => setAgPass(e.target.value)}
                  required
                  minLength={6}
                />
                <select
                  className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                  value={agRole}
                  onChange={(e) => setAgRole(e.target.value as 'admin' | 'agent')}
                >
                  <option value="agent">{t('普通客服（仅工作台）')}</option>
                  <option value="admin">{t('管理员（工作台 + 配置后台）')}</option>
                </select>
                <label className="block text-xs text-slate-500">
                  {t('同时接待上限（V1.5 智能分配用，1–100）')}
                  <input
                    type="number"
                    min={1}
                    max={100}
                    className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                    value={agMax}
                    onChange={(e) => setAgMax(e.target.value)}
                  />
                </label>
                <button type="submit" className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-medium text-sm">
                  {t('创建账号')}
                </button>
                </form>
              </AdminModal>
            )}
            <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
              {agents.map((a) => (
                <div key={a.id} className="p-4 flex items-start justify-between text-sm gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    {/* V1.7：头像预览（默认 = 本站 LOGO） */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={withBase(a.avatarUrl || DEFAULT_AVATAR_URL)}
                      alt={a.displayName}
                      className="w-10 h-10 rounded-full object-cover border border-slate-200 shrink-0 bg-white"
                    />
                    <div className="min-w-0">
                    {editingAgentId === a.id ? (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <input
                          className="w-40 border border-slate-200 rounded-lg px-2 py-1 text-sm"
                          value={editingAgentName}
                          maxLength={64}
                          autoFocus
                          onChange={(e) => setEditingAgentName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void saveAgentDisplayName(a.id);
                            if (e.key === 'Escape') {
                              setEditingAgentId(null);
                              setEditingAgentName('');
                            }
                          }}
                          aria-label={t('客服昵称')}
                          data-testid={`agent-name-input-${a.id}`}
                        />
                        <button
                          type="button"
                          onClick={() => void saveAgentDisplayName(a.id)}
                          className="text-xs px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
                          data-testid={`agent-name-save-${a.id}`}
                        >
                          {t('保存')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAgentId(null);
                            setEditingAgentName('');
                          }}
                          className="text-xs px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50"
                        >
                          {t('取消')}
                        </button>
                        <span className="text-xs text-slate-400">(@{a.username})</span>
                      </div>
                    ) : (
                      <div className="font-medium text-slate-900 flex items-center gap-2 flex-wrap">
                        <span data-testid={`agent-name-${a.id}`}>{a.displayName}</span>
                        <span className="text-xs text-slate-400">(@{a.username})</span>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAgentId(a.id);
                            setEditingAgentName(a.displayName);
                          }}
                          className="text-[11px] px-2 py-0.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-blue-600"
                          data-testid={`edit-agent-name-${a.id}`}
                        >
                          {t('编辑昵称')}
                        </button>
                      </div>
                    )}
                    <div className="text-xs text-slate-500">
                      {t('角色：{role} · 状态：{status} · {active}', {
                        role: a.role,
                        status: a.status,
                        active: t(a.isActive ? '已启用' : '已停用'),
                      })}
                    </div>
                    {/* V1.6：头像设置 */}
                    <div className="mt-2 flex items-center gap-2 flex-wrap">
                      <input
                        id={`avatar-input-${a.id}`}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) await uploadAgentAvatar(a.id, f);
                        }}
                      />
                      <button
                        onClick={() => setAvatarPicker(avatarPicker === a.id ? null : a.id)}
                        className="text-[11px] px-2 py-1 rounded-lg border border-slate-200 hover:bg-slate-50"
                      >
                        {avatarPicker === a.id ? t('收起头像') : t('选择头像')}
                      </button>
                      <label className="text-[11px] text-slate-500 flex items-center gap-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={a.showAvatar !== false}
                          onChange={(e) => void patchAgent(a.id, { showAvatar: e.target.checked }, '头像显示已更新')}
                          className="w-3.5 h-3.5 accent-blue-600"
                        />
                        {t('显示客服头像')}
                      </label>
                    </div>

                    {/* V1.8：预设头像选择器（默认 = 本站 LOGO + 15 个角色头像 + 自定义上传） */}
                    {avatarPicker === a.id && (
                      <div className="mt-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                        <div className="text-[11px] text-slate-500 mb-2">
                          {t('默认头像为本站 LOGO，也可从预设里选一个，或自定义上传：')}
                        </div>
                        <div className="grid grid-cols-8 gap-2 max-w-[420px]">
                          {PRESET_AVATARS.map((p) => {
                            const active = (a.avatarUrl || DEFAULT_AVATAR_URL) === p.url;
                            const name = locale === 'en' ? p.labelEn : p.label;
                            return (
                              <button
                                key={p.url}
                                title={name}
                                onClick={() => void patchAgent(a.id, { avatarUrl: p.url }, '头像已更新')}
                                className={`w-10 h-10 rounded-full overflow-hidden border-2 transition ${
                                  active ? 'border-blue-500 ring-2 ring-blue-100' : 'border-slate-200 hover:border-slate-400'
                                }`}
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={withBase(p.url)} alt={name} className="w-full h-full object-cover" />
                              </button>
                            );
                          })}
                          <label
                            htmlFor={`avatar-input-${a.id}`}
                            title={t('自定义上传')}
                            className="w-10 h-10 rounded-full border-2 border-dashed border-slate-300 hover:border-blue-400 flex items-center justify-center text-slate-400 text-lg cursor-pointer bg-white"
                          >
                            +
                          </label>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-2">
                          {t('预设头像分男女与不同装扮、发型；也支持 png / jpg / webp / gif 自定义上传。')}
                        </div>
                      </div>
                    )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-xs text-slate-500 flex items-center gap-1.5">
                      {t('接待上限')}
                      <input
                        type="number"
                        min={1}
                        max={100}
                        defaultValue={a.maxConcurrentChats ?? 10}
                        onBlur={async (e) => {
                          const v = Math.max(1, Math.min(100, Number(e.target.value) || 10));
                          if (v === (a.maxConcurrentChats ?? 10)) return;
                          await fetch(`/api/admin/agents/${a.id}`, {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ maxConcurrentChats: v }),
                          });
                          notify(t('接待上限已更新'));
                          void loadAll();
                        }}
                        className="w-16 border border-slate-200 rounded-lg px-2 py-1 text-xs"
                      />
                    </label>
                    {a.role !== 'owner' && (
                      <button
                        onClick={async () => {
                          await fetch(`/api/admin/agents/${a.id}`, {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ isActive: !a.isActive }),
                          });
                          void loadAll();
                        }}
                        className="text-xs px-3 py-1 rounded-lg border border-slate-200 hover:bg-slate-50"
                      >
                        {a.isActive ? t('停用') : t('启用')}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tab 4: Canned Responses & Tags */}
        {tab === 'canned' && (
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-semibold text-slate-900">{t('快捷话术（工作台输入 / 触发）')}</h2>
                <button
                  type="button"
                  onClick={() => setCannedModalOpen(true)}
                  className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
                  data-testid="open-canned-modal"
                >
                  + {t('添加快捷话术')}
                </button>
              </div>
              {cannedModalOpen && (
                <AdminModal
                  title={t('添加快捷话术')}
                  onClose={() => setCannedModalOpen(false)}
                  testId="canned-modal"
                >
                  <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await fetch('/api/admin/canned-responses', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ shortcut: crShortcut, title: crTitle, content: crContent }),
                  });
                  setCrShortcut('');
                  setCrTitle('');
                  setCrContent('');
                  setCannedModalOpen(false);
                  notify(t('快捷话术已添加'));
                  void loadAll();
                }}
                className="space-y-2.5 text-sm"
              >
                <div className="flex gap-2">
                  <input
                    className="w-32 border border-slate-200 rounded-lg px-3 py-1.5 text-xs"
                    placeholder={t('触发词 如 hi')}
                    value={crShortcut}
                    onChange={(e) => setCrShortcut(e.target.value)}
                    required
                  />
                  <input
                    className="flex-1 border border-slate-200 rounded-lg px-3 py-1.5 text-xs"
                    placeholder={t('标题 如 欢迎语')}
                    value={crTitle}
                    onChange={(e) => setCrTitle(e.target.value)}
                    required
                  />
                </div>
                <textarea
                  rows={2}
                  className="w-full border border-slate-200 rounded-lg px-3 py-1.5 text-xs"
                  placeholder={t('回复正文…')}
                  value={crContent}
                  onChange={(e) => setCrContent(e.target.value)}
                  required
                />
                <button type="submit" className="px-4 py-1.5 rounded-lg bg-blue-600 text-white text-xs">
                  {t('添加话术')}
                </button>
                  </form>
                </AdminModal>
              )}
              <div className="divide-y divide-slate-100">
                {canned.map((c) => (
                  <div key={c.id} className="py-2.5 flex items-start justify-between gap-2 text-xs">
                    <div>
                      <div className="font-medium text-slate-800">
                        /{c.shortcut} · {c.title}
                      </div>
                      <div className="text-slate-500 mt-0.5">{c.content}</div>
                    </div>
                    <button
                      onClick={async () => {
                        await fetch(`/api/admin/canned-responses?id=${c.id}`, { method: 'DELETE' });
                        void loadAll();
                      }}
                      className="text-red-500 hover:underline shrink-0"
                    >
                      {t('删除')}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-semibold text-slate-900">{t('会话标签')}</h2>
                <button
                  type="button"
                  onClick={() => setTagModalOpen(true)}
                  className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
                  data-testid="open-tag-modal"
                >
                  + {t('添加标签')}
                </button>
              </div>
              {tagModalOpen && (
                <AdminModal
                  title={t('添加标签')}
                  onClose={() => setTagModalOpen(false)}
                  size="sm"
                  testId="tag-modal"
                >
                  <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await fetch('/api/admin/tags', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name: tagName, color: tagColor }),
                  });
                  setTagName('');
                  setTagModalOpen(false);
                  notify(t('标签已添加'));
                  void loadAll();
                }}
                className="flex gap-2"
              >
                <input
                  className="flex-1 border border-slate-200 rounded-lg px-3 py-1.5 text-xs"
                  placeholder={t('标签名 如 支付问题 / VIP / 技术故障')}
                  value={tagName}
                  onChange={(e) => setTagName(e.target.value)}
                  required
                />
                <input
                  type="color"
                  className="w-10 h-8 border border-slate-200 rounded-lg p-0.5"
                  value={tagColor}
                  onChange={(e) => setTagColor(e.target.value)}
                />
                <button type="submit" className="px-4 py-1.5 rounded-lg bg-blue-600 text-white text-xs">
                  {t('添加')}
                </button>
                  </form>
                </AdminModal>
              )}
              <div className="flex flex-wrap gap-2">
                {tags.map((t) => (
                  <span
                    key={t.id}
                    className="inline-flex items-center gap-1.5 text-xs text-white px-2.5 py-1 rounded-full"
                    style={{ backgroundColor: t.color }}
                  >
                    {t.name}
                    <button
                      onClick={async () => {
                        await fetch(`/api/admin/tags?id=${t.id}`, { method: 'DELETE' });
                        void loadAll();
                      }}
                      className="hover:opacity-75"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Tab 5: 自动问候与触发器 */}
        {tab === 'triggers' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">
                {t('自动问候与触发器 ({n})', { n: triggers.length })}
              </h2>
              <button
                type="button"
                onClick={openNewTriggerModal}
                className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
                data-testid="open-trigger-modal"
              >
                + {t('添加触发器')}
              </button>
            </div>

            {triggerModalOpen && (
              <AdminModal
                title={
                  tgEditingId
                    ? t('编辑触发器 #{id}', { id: tgEditingId })
                    : t('新增自动问候 / 触发器')
                }
                onClose={closeTriggerModal}
                size="lg"
                testId="trigger-modal"
              >
                <p className="text-xs text-slate-500 mb-4">
                  {t('访客已有进行中的会话时不再打扰；同一条规则默认每个访客只展示一次。')}
                </p>
                <form onSubmit={saveTrigger} className="space-y-3 text-sm">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">{t('所属站点')}</label>
                  <select
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                    value={tgSiteId}
                    onChange={(e) => setTgSiteId(Number(e.target.value))}
                  >
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}（{s.siteKey}）
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">{t('规则名称')}</label>
                  <input
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                    placeholder={t('例如：首页欢迎语 / 价格页挽留')}
                    value={tgName}
                    onChange={(e) => setTgName(e.target.value)}
                    required
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">{t('触发时机')}</label>
                    <select
                      className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                      value={tgEvent}
                      onChange={(e) => setTgEvent(e.target.value as TriggerEvent)}
                    >
                      {(Object.keys(TRIGGER_EVENT_LABEL) as TriggerEvent[]).map((ev) => (
                        <option key={ev} value={ev}>
                          {t(TRIGGER_EVENT_LABEL[ev])}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">{t('延迟（秒）')}</label>
                    <input
                      type="number"
                      min={0}
                      max={600}
                      className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                      value={tgDelay}
                      onChange={(e) => setTgDelay(Number(e.target.value))}
                      disabled={tgEvent === 'exit'}
                    />
                  </div>
                </div>
                {tgEvent === 'page' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      {t('页面匹配（多个用换行或逗号分隔，* 匹配任意字符）')}
                    </label>
                    <textarea
                      rows={2}
                      className="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono"
                      placeholder={'/pricing\n/products/*'}
                      value={tgPageMatch}
                      onChange={(e) => setTgPageMatch(e.target.value)}
                      required
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">{t('问候语')}</label>
                  <textarea
                    rows={3}
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                    placeholder={t('您好！有任何问题都可以直接问我～')}
                    value={tgMessage}
                    onChange={(e) => setTgMessage(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">{t('显示的客服昵称（可选）')}</label>
                  <input
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                    placeholder={t('例如：小蛙')}
                    value={tgAgentName}
                    onChange={(e) => setTgAgentName(e.target.value)}
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input type="checkbox" checked={tgAutoOpen} onChange={(e) => setTgAutoOpen(e.target.checked)} />
                  {t('触发时自动展开聊天窗口（否则只显示气泡）')}
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input type="checkbox" checked={tgOnce} onChange={(e) => setTgOnce(e.target.checked)} />
                  {t('每个访客只展示一次（取消勾选 = 每次浏览会话都展示）')}
                </label>
                <div className="flex gap-2">
                  <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm">
                    {tgEditingId ? t('保存修改') : t('创建触发器')}
                  </button>
                  {tgEditingId && (
                    <button
                      type="button"
                      onClick={closeTriggerModal}
                      className="px-4 py-2 rounded-lg bg-white border border-slate-200 text-slate-600 text-sm"
                    >
                      {t('取消编辑')}
                    </button>
                  )}
                </div>
                </form>
              </AdminModal>
            )}

            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <h2 className="font-semibold text-slate-900 mb-4">{t('已配置的触发器')}</h2>
              {triggers.length === 0 && (
                <p className="text-sm text-slate-400">{t('还没有触发器，点击上方按钮创建第一条自动问候。')}</p>
              )}
              <div className="divide-y divide-slate-100">
                {triggers.map((t) => (
                  <div key={t.id} className="py-3 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-slate-800 text-sm">{t.name}</span>
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{t.siteName}</span>
                        <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-600">
                          {translate(TRIGGER_EVENT_LABEL[t.event])}
                          {t.event === 'exit' ? '' : ` · ${t.delaySec}s`}
                        </span>
                        {t.pageMatch && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-mono">
                            {t.pageMatch.replace(/\n/g, ' | ')}
                          </span>
                        )}
                        {t.autoOpen && <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">{translate('自动展开')}</span>}
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">
                          {t.oncePerVisitor ? translate('每访客一次') : translate('每次会话')}
                        </span>
                        {!t.enabled && <span className="px-2 py-0.5 rounded-full bg-red-50 text-red-600">{translate('已停用')}</span>}
                      </div>
                      <div className="text-slate-600 mt-1 whitespace-pre-wrap break-words">
                        {t.agentName ? `${t.agentName}：` : ''}
                        {t.message}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <button
                        onClick={() => void patchTrigger(t.id, { enabled: !t.enabled })}
                        className="text-slate-600 hover:underline"
                      >
                        {t.enabled ? translate('停用') : translate('启用')}
                      </button>
                      <button onClick={() => startEditTrigger(t)} className="text-blue-600 hover:underline">
                        {translate('编辑')}
                      </button>
                      <button
                        onClick={async () => {
                          await fetch(`/api/admin/triggers/${t.id}`, { method: 'DELETE' });
                          if (tgEditingId === t.id) closeTriggerModal();
                          notify(translate('触发器已删除'));
                          void loadAll();
                        }}
                        className="text-red-500 hover:underline"
                      >
                        {translate('删除')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Tab 6: Ecommerce Products */}
        {tab === 'products' && (
          <AdminProductsTab
            sites={sites.map((s) => ({
              id: s.id,
              name: s.name,
              siteKey: s.siteKey,
              productCardImageRatio: s.widgetConfig.productCardImageRatio,
            }))}
            notify={notify}
            onCountChange={setProductCount}
          />
        )}

        {/* 批次 F：知识库问答机器人 */}
        {tab === 'kb' && (
          <AdminKbTab sites={sites} notify={notify} onSaved={() => void loadAll()} />
        )}
      </div>
    </div>
  );
}
