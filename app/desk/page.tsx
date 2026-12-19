'use client';

import Link from 'next/link';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { withBase } from '@/lib/base-path';
import { resolveAvatarSize, resolveBotAvatarUrl } from '@/lib/avatars';
import { EmojiPicker } from '@/components/emoji-picker';
import { BrandLogo } from '@/components/brand-logo';
import { AgentAvatar } from '@/components/agent-avatar';
import { LanguageSwitcher } from '@/components/language-switcher';
import { IconBell, IconBellOff, IconLogOut, IconSettings, IconShoppingBag } from '@/components/icons';
import { ProductCardView, QuickRepliesView, type RichProductCard } from '@/components/rich-message-card';
import { DeskProductPicker } from '@/components/desk-product-picker';
import {
  PRODUCT_CARD_AUTO_MAX_WIDTH,
  type ProductCardSize,
  type ProductImageRatio,
} from '@/lib/product-card';
import { useI18n } from '@/components/i18n-provider';
import type { TranslateParams } from '@/lib/i18n';
import {
  getDesktopNotificationPermission,
  playNotificationBeep,
  requestDesktopNotificationPermission,
  showDesktopNotification,
} from '@/lib/notify';
import type { OnlineVisitor } from '@/lib/repos/presence';

interface Tag {
  id: number;
  name: string;
  color: string;
}

interface SiteOption {
  id: number;
  siteKey: string;
  name: string;
  color: string;
  routingMode: 'manual' | 'round_robin' | 'least_busy';
  autoTransferSec: number;
  productCardSize?: ProductCardSize;
  productCardWidth?: number;
  productCardImageRatio?: ProductImageRatio;
  botAvatarUrl?: string;
  botAvatarSize?: number;
  agentAvatarSize?: number;
}

interface AgentOption {
  id: number;
  displayName: string;
  status: 'online' | 'away' | 'offline';
  openCount: number;
  maxConcurrentChats: number;
}

const AGENT_STATUS_LABEL: Record<string, string> = {
  online: '在线',
  away: '暂离',
  offline: '离线',
};

const ROUTING_MODE_LABEL: Record<string, string> = {
  manual: '手动接单',
  round_robin: '轮询分配',
  least_busy: '空闲优先',
};

/** V1.5 · 批次 5：协作人（被 @ 进来一起接待的同事，不改变负责人） */
interface Participant {
  conversationId: number;
  agentId: number;
  displayName: string;
  status: 'online' | 'away' | 'offline';
  invitedByAgentId: number | null;
  createdAt: string;
}

interface Conversation {
  id: number;
  ticketNo: string;
  siteId: number;
  siteKey: string;
  siteName: string;
  siteColor: string;
  visitorId: number;
  visitorName: string;
  visitorPhone: string;
  visitorEmail: string;
  visitorExternalId: string | null;
  status: 'queued' | 'active' | 'resolved' | 'offline' | 'bot';
  assignedAgentId: number | null;
  assignedAgentName: string | null;
  unreadAgentCount: number;
  lastMessagePreview: string;
  lastMessageAt: string;
  csatScore: number | null;
  csatComment: string;
  tags: Tag[];
  /** V1.5 · 批次 5：协作人（列表与详情接口都会返回） */
  participants: Participant[];
}

interface Attachment {
  url: string;
  name: string;
  mime: string;
  size: number;
  productCard?: RichProductCard;
  quickReplies?: string[];
  handoff?: boolean;
}

interface Message {
  id: number;
  senderType: 'visitor' | 'agent' | 'system' | 'bot';
  /** 发送者 id（字符串化）；客服消息 = 客服 id，用于判断「是不是我发的」 */
  senderId: string;
  senderName: string;
  isInternalNote: boolean;
  msgType: string;
  content: string;
  attachments: Attachment[];
  source: string;
  /** V1.5 · 批次 5：编辑 / 撤回时间（null = 未改过） */
  editedAt: string | null;
  recalledAt: string | null;
  createdAt: string;
  /** V1.6：客服头像 */
  senderAvatarUrl?: string | null;
  /** V1.6：该客服是否开启「显示头像」 */
  senderShowAvatar?: boolean;
}

interface ContextSection {
  title: string;
  /** 可选图片：显示在分组标题左侧 */
  image?: string;
  items: Array<{
    label: string;
    value: string;
    badge?: string;
    /** 可选图片（缩略图 / 圆形头像） */
    image?: string;
    imageShape?: 'circle' | 'rounded' | 'square';
    href?: string;
  }>;
}

interface CannedResponse {
  id: number;
  shortcut: string;
  title: string;
  content: string;
  category: string;
}

const SOURCE_LABEL: Record<string, string> = {
  web: '网页',
  desk: '工作台',
  dingtalk: '钉钉',
  wecom: '企微',
  telegram: 'Telegram',
  feishu: '飞书',
  slack: 'Slack',
};

/** 翻译函数签名（与 `useI18n()` 的 `t` 一致） */
type TranslateFn = (key: string, params?: TranslateParams) => string;

function formatDuration(sec: number, t: TranslateFn): string {
  if (!sec || sec < 0) return t('刚刚');
  if (sec < 60) return t('{sec} 秒', { sec });
  const m = Math.floor(sec / 60);
  if (m < 60) return t('{m} 分钟', { m });
  const h = Math.floor(m / 60);
  return t('{h} 小时 {m} 分', { h, m: m % 60 });
}

// ------------------------------------------------------------------
// V1.5 · 批次 6：历史搜索 / 访客档案 / 导出与邮件发送
// ------------------------------------------------------------------

type ConvStatus = 'queued' | 'active' | 'resolved' | 'offline' | 'bot';

const CONV_STATUS_LABEL: Record<ConvStatus, string> = {
  queued: '排队中',
  active: '接待中',
  resolved: '已解决',
  offline: '离线留言',
  bot: '机器人接待',
};

interface SearchMatch {
  messageId: number;
  senderType: 'visitor' | 'agent' | 'system' | 'bot';
  senderName: string;
  isInternalNote: boolean;
  snippet: string;
  createdAt: string;
}

interface SearchResultItem {
  conversationId: number;
  ticketNo: string;
  siteId: number;
  siteName: string;
  siteColor: string;
  status: ConvStatus;
  visitorId: number;
  visitorName: string;
  visitorEmail: string;
  assignedAgentName: string | null;
  lastMessagePreview: string;
  lastMessageAt: string;
  createdAt: string;
  matchType: 'message' | 'conversation';
  matchCount: number;
  matches: SearchMatch[];
}

interface SearchResponse {
  query: string;
  total: number;
  truncated: boolean;
  from: string;
  to: string;
  results: SearchResultItem[];
}

interface VisitorSessionItem {
  sessionKey: string;
  pageUrl: string;
  pageTitle: string;
  referrer: string;
  device: string;
  browser: string;
  os: string;
  ip: string;
  startedAt: string;
  lastSeenAt: string;
  onlineSeconds: number;
  isOnline: boolean;
}

interface VisitorProfileData {
  visitor: {
    id: number;
    siteId: number;
    siteKey: string;
    siteName: string;
    siteColor: string;
    visitorToken: string;
    externalUserId: string | null;
    name: string;
    email: string;
    phone: string;
    avatar: string;
    note: string;
    meta: Record<string, unknown>;
    lastPageUrl: string;
    isBanned: boolean;
    isOnline: boolean;
    createdAt: string;
    lastSeenAt: string;
  };
  stats: {
    conversationCount: number;
    openCount: number;
    resolvedCount: number;
    firstConversationAt: string | null;
    lastConversationAt: string | null;
    visitorMessages: number;
    agentMessages: number;
    csatCount: number;
    csatAvg: number | null;
    sessionCount: number;
    pageviewCount: number;
  };
  conversations: Conversation[];
  sessions: VisitorSessionItem[];
  pageviews: Array<{ url: string; title: string; at: string }>;
}

interface MailStatus {
  configured: boolean;
  host: string;
  port: number;
  secure: boolean;
  from: string;
  auth: boolean;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 关键词高亮：大小写不敏感，所有命中都包 <mark> */
function highlightText(text: string, keyword: string): React.ReactNode {
  const kw = keyword.trim();
  if (!kw || !text) return text;
  const re = new RegExp(escapeRegExp(kw), 'gi');
  const parts: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let guard = 0;
  while ((m = re.exec(text)) && guard < 500) {
    guard += 1;
    if (m[0].length === 0) {
      re.lastIndex += 1;
      continue;
    }
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push(
      <mark key={`${m.index}-${guard}`} className="bg-amber-200 text-amber-950 rounded px-0.5">
        {m[0]}
      </mark>,
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts.length ? parts : text;
}

function senderRoleLabel(senderType: 'visitor' | 'agent' | 'system' | 'bot', t: TranslateFn): string {
  return senderType === 'visitor'
    ? t('访客')
    : senderType === 'agent'
      ? t('客服')
      : senderType === 'bot'
        ? t('机器人')
        : t('系统');
}

/** 从 Content-Disposition 里取文件名（优先 filename*=UTF-8''…） */
function parseContentDispositionFilename(header: string | null): string | null {
  if (!header) return null;
  const star = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header);
  if (star) {
    const raw = star[1].trim().replace(/^"|"$/g, '');
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  const quoted = /filename\s*=\s*"([^"]+)"/i.exec(header);
  if (quoted) return quoted[1].trim();
  const plain = /filename\s*=\s*([^;]+)/i.exec(header);
  return plain ? plain[1].trim() : null;
}

/** 弹窗 / 抽屉通用：Esc 关闭 + 打开时锁住页面背景滚动 */
function useDialogBehavior(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);
}

interface HistorySearchPanelProps {
  sites: SiteOption[];
  onClose: () => void;
  onOpenConversation: (conversationId: number) => void;
}

function HistorySearchPanel({ sites, onClose, onOpenConversation }: HistorySearchPanelProps) {
  const { t, tApi } = useI18n();
  const [keyword, setKeyword] = useState('');
  const [siteId, setSiteId] = useState('');
  const [status, setStatus] = useState<string>('all');
  const [assigned, setAssigned] = useState<string>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [internal, setInternal] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [searched, setSearched] = useState(false);

  useDialogBehavior(true, onClose);

  const runSearch = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      qs.set('q', keyword.trim());
      if (siteId) qs.set('siteId', siteId);
      qs.set('status', status);
      qs.set('assigned', assigned);
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      qs.set('internal', internal ? '1' : '0');
      qs.set('limit', '30');
      const res = await fetch(withBase(`/api/desk/search?${qs.toString()}`));
      const json = (await res.json()) as { ok: boolean; data?: SearchResponse; error?: string };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error ? tApi(json.error) : t('搜索失败，请稍后重试'));
        setResult(null);
        setSearched(true);
        return;
      }
      setResult(json.data);
      setSearched(true);
    } catch {
      setError(t('搜索失败，请稍后重试'));
      setResult(null);
      setSearched(true);
    } finally {
      setLoading(false);
    }
  }, [keyword, siteId, status, assigned, from, to, internal, t, tApi]);

  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="fixed inset-0 bg-slate-900/40" onClick={onClose} />
      <div
        role="dialog"
        aria-label={t('历史搜索')}
        className="relative z-10 h-full w-96 max-w-full bg-white shadow-xl flex flex-col"
      >
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="font-semibold text-sm text-slate-900">{t('历史搜索')}</div>
          <button
            type="button"
            aria-label={t('关闭搜索')}
            onClick={onClose}
            className="px-2 py-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            ✕
          </button>
        </div>

        <div className="p-3 border-b border-slate-200 space-y-2 shrink-0">
          <input
            aria-label={t('搜索关键词')}
            className="w-full text-xs border border-slate-200 rounded-lg px-2.5 py-1.5"
            placeholder={t('搜索聊天内容 / 工单号 / 访客')}
            value={keyword}
            autoFocus
            onChange={(e) => setKeyword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void runSearch();
              }
            }}
          />
          <div className="flex gap-2">
            <select
              aria-label={t('搜索站点')}
              value={siteId}
              onChange={(e) => setSiteId(e.target.value)}
              className="flex-1 text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-slate-50"
            >
              <option value="">{t('全部站点')}</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <select
              aria-label={t('搜索状态')}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-slate-50"
            >
              <option value="all">{t('全部')}</option>
              <option value="open">{t('进行中')}</option>
              <option value="queued">{t('排队中')}</option>
              <option value="active">{t('接待中')}</option>
              <option value="resolved">{t('已解决')}</option>
              <option value="offline">{t('离线留言')}</option>
            </select>
          </div>
          <div className="flex gap-2">
            <select
              aria-label={t('搜索归属')}
              value={assigned}
              onChange={(e) => setAssigned(e.target.value)}
              className="text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-slate-50"
            >
              <option value="all">{t('全部')}</option>
              <option value="mine">{t('我负责的')}</option>
              <option value="unassigned">{t('未分配')}</option>
            </select>
            <input
              type="date"
              aria-label={t('搜索起始日期')}
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="flex-1 text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-slate-50"
            />
            <input
              type="date"
              aria-label={t('搜索结束日期')}
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="flex-1 text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-slate-50"
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              <input
                type="checkbox"
                aria-label={t('搜索包含内部备注')}
                checked={internal}
                onChange={(e) => setInternal(e.target.checked)}
              />
              {t('包含内部备注')}
            </label>
            <button
              type="button"
              aria-label={t('开始搜索')}
              onClick={() => void runSearch()}
              disabled={loading}
              className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs hover:bg-blue-700 disabled:opacity-50"
            >
              {loading ? t('搜索中…') : t('搜索')}
            </button>
          </div>
          <div className="text-[11px] text-slate-400">{t('留空日期 = 默认最近 90 天')}</div>
          {error && (
            <div className="text-xs px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700">{error}</div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto">
          {!searched && !loading && (
            <div className="p-8 text-center text-xs text-slate-400">
              {t('输入关键词后回车或点「搜索」开始查找历史会话')}
            </div>
          )}
          {searched && result && (
            <>
              <div className="px-3 py-2 text-[11px] text-slate-500 bg-slate-50 border-b border-slate-100">
                {t('共 {total} 个会话（{from} ~ {to}）', {
                  total: result.total,
                  from: result.from,
                  to: result.to,
                })}
                {result.truncated && <span className="text-amber-600 ml-1">{t('结果较多，仅显示部分')}</span>}
              </div>
              {result.results.length === 0 && (
                <div data-testid="search-empty" className="p-8 text-center text-xs text-slate-400">
                  {t('没有找到匹配的会话')}
                </div>
              )}
              <div className="divide-y divide-slate-100">
                {result.results.map((r) => (
                  <button
                    key={r.conversationId}
                    type="button"
                    data-testid="search-result"
                    data-conversation-id={r.conversationId}
                    onClick={() => {
                      onOpenConversation(r.conversationId);
                      onClose();
                    }}
                    className="w-full text-left p-3 hover:bg-slate-50 transition"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs text-slate-400 shrink-0">#{r.ticketNo}</span>
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: r.siteColor || '#2563eb' }}
                        />
                        <span className="text-[11px] text-slate-500 truncate">{r.siteName}</span>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded-full shrink-0 ${
                            r.status === 'resolved' ? 'bg-slate-100 text-slate-500' : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {t(CONV_STATUS_LABEL[r.status] || r.status)}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400 shrink-0">{String(r.lastMessageAt || '').slice(5, 16)}</span>
                    </div>
                    <div className="text-xs text-slate-600 truncate">
                      {r.visitorName || t('匿名访客')}
                      {r.visitorEmail ? ` · ${r.visitorEmail}` : ''} · {r.assignedAgentName || t('未认领')}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-[11px]">
                      {r.matchCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700">
                          {t('命中 {count} 条', { count: r.matchCount })}
                        </span>
                      )}
                      {r.matchType === 'conversation' && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">{t('匹配工单号/访客')}</span>
                      )}
                    </div>
                    {r.matches.slice(0, 3).map((m) => (
                      <div
                        key={m.messageId}
                        data-testid="search-snippet"
                        className={`mt-1.5 px-2 py-1.5 rounded-lg border text-xs ${
                          m.isInternalNote
                            ? 'bg-amber-50 border-amber-200 text-amber-950'
                            : 'bg-slate-50 border-slate-100 text-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mb-0.5">
                          <span>
                            {senderRoleLabel(m.senderType, t)}
                            {m.senderName ? ` · ${m.senderName}` : ''}
                          </span>
                          <span>{String(m.createdAt || '').slice(5, 16)}</span>
                          {m.isInternalNote && (
                            <span
                              data-testid="search-internal-badge"
                              className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[10px]"
                            >
                              {t('内部')}
                            </span>
                          )}
                        </div>
                        <div className="break-words whitespace-pre-wrap">{highlightText(m.snippet || '', result.query)}</div>
                      </div>
                    ))}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------
// V1.5 · 批次 7：工单（离线留言 → 工单 → 跟进）
// ------------------------------------------------------------------

type TicketStatus = 'open' | 'processing' | 'resolved' | 'closed';
type TicketPriority = 'low' | 'normal' | 'high';

interface TicketItem {
  id: number;
  ticketNo: string;
  conversationId: number;
  conversationTicketNo: string;
  conversationStatus: ConvStatus;
  siteId: number;
  siteKey: string;
  siteName: string;
  visitorId: number | null;
  visitorName: string;
  subject: string;
  content: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  status: TicketStatus;
  priority: TicketPriority;
  source: 'offline' | 'desk' | 'channel';
  assignedAgentId: number | null;
  assignedAgentName: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  lastReplyAt: string | null;
  ageMinutes: number;
}

interface TicketNote {
  id: number;
  ticketId: number;
  agentId: number | null;
  agentName: string;
  content: string;
  createdAt: string;
}

const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  open: '待处理',
  processing: '处理中',
  resolved: '已解决',
  closed: '已关闭',
};

const TICKET_PRIORITY_LABEL: Record<TicketPriority, string> = {
  low: '低',
  normal: '普通',
  high: '高',
};

const TICKET_SOURCE_LABEL: Record<string, string> = {
  offline: '离线留言',
  desk: '工作台',
  channel: '渠道',
};

function ticketAgeText(minutes: number, t: TranslateFn): string {
  if (!minutes || minutes < 1) return t('刚刚');
  if (minutes < 60) return t('{minutes} 分钟', { minutes });
  const h = Math.floor(minutes / 60);
  if (h < 24) return t('{h} 小时', { h });
  return t('{days} 天', { days: Math.floor(h / 24) });
}

interface TicketsPanelProps {
  sites: SiteOption[];
  agents: AgentOption[];
  onClose: () => void;
  onOpenConversation: (conversationId: number) => void;
  /** 打开面板时默认选中的工单 id（刚「转工单」出来的那张） */
  initialTicketId?: number | null;
}

function TicketsPanel({ sites, agents, onClose, onOpenConversation, initialTicketId }: TicketsPanelProps) {
  const { t, tApi } = useI18n();
  const [siteId, setSiteId] = useState('');
  const [status, setStatus] = useState<string>('all');
  const [assigned, setAssigned] = useState<string>('all');
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [selectedId, setSelectedId] = useState<number | null>(initialTicketId ?? null);
  const [detail, setDetail] = useState<TicketItem | null>(null);
  const [notes, setNotes] = useState<TicketNote[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [noteText, setNoteText] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);
  const [patching, setPatching] = useState(false);
  const [notice, setNotice] = useState('');

  /**
   * 工单列表的 map 回调参数叫 `t`（覆盖了翻译函数 `t`），
   * 所以这里先在组件作用域准备好译文，列表里直接用。
   */
  const ticketStatusText = (s: TicketStatus) => t(TICKET_STATUS_LABEL[s]);
  const ticketAgeLabel = (minutes: number) => ticketAgeText(minutes, t);
  const unassignedText = t('未指派');

  useDialogBehavior(true, onClose);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (siteId) qs.set('siteId', siteId);
      qs.set('status', status);
      qs.set('assigned', assigned);
      qs.set('limit', '50');
      const res = await fetch(withBase(`/api/desk/tickets?${qs.toString()}`));
      const json = (await res.json()) as {
        ok: boolean;
        data?: { tickets: TicketItem[]; counts: Record<string, number> };
        error?: string;
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error ? tApi(json.error) : t('加载工单失败'));
        setTickets([]);
        return;
      }
      setTickets(json.data.tickets);
      setCounts(json.data.counts || {});
    } catch {
      setError(t('加载工单失败'));
    } finally {
      setLoading(false);
    }
  }, [siteId, status, assigned, t, tApi]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const loadDetail = useCallback(async (id: number) => {
    setDetailLoading(true);
    setDetailError('');
    try {
      const res = await fetch(withBase(`/api/desk/tickets/${id}`));
      const json = (await res.json()) as {
        ok: boolean;
        data?: { ticket: TicketItem; notes: TicketNote[] };
        error?: string;
      };
      if (!res.ok || !json.ok || !json.data) {
        setDetailError(json.error ? tApi(json.error) : t('加载工单详情失败'));
        setDetail(null);
        setNotes([]);
        return;
      }
      setDetail(json.data.ticket);
      setNotes(json.data.notes || []);
    } catch {
      setDetailError(t('加载工单详情失败'));
    } finally {
      setDetailLoading(false);
    }
  }, [t, tApi]);

  useEffect(() => {
    if (selectedId) void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const patch = async (body: Record<string, unknown>) => {
    if (!detail || patching) return;
    setPatching(true);
    setNotice('');
    try {
      const res = await fetch(withBase(`/api/desk/tickets/${detail.id}`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as { ok: boolean; data?: { ticket: TicketItem }; error?: string };
      if (!res.ok || !json.ok || !json.data) {
        setDetailError(json.error ? tApi(json.error) : t('更新工单失败'));
        return;
      }
      setDetail(json.data.ticket);
      setDetailError('');
      setNotice(t('已保存'));
      void loadList();
    } catch {
      setDetailError(t('更新工单失败'));
    } finally {
      setPatching(false);
    }
  };

  const addNote = async () => {
    if (!detail || noteSaving) return;
    const content = noteText.trim();
    if (!content) return;
    setNoteSaving(true);
    try {
      const res = await fetch(withBase(`/api/desk/tickets/${detail.id}/notes`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      });
      const json = (await res.json()) as { ok: boolean; data?: { notes: TicketNote[] }; error?: string };
      if (!res.ok || !json.ok || !json.data) {
        setDetailError(json.error ? tApi(json.error) : t('备注写入失败'));
        return;
      }
      setNotes(json.data.notes || []);
      setNoteText('');
      setDetailError('');
    } catch {
      setDetailError(t('备注写入失败'));
    } finally {
      setNoteSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex" role="dialog" aria-modal="true" aria-label={t('工单')}>
      <div className="fixed inset-0 bg-slate-900/40" onClick={onClose} />
      <div className="relative ml-auto z-10 w-full max-w-4xl bg-white h-full shadow-2xl flex flex-col">
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="font-semibold text-sm text-slate-900">{t('工单（离线留言）')}</div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('关闭工单面板')}
            className="text-slate-400 hover:text-slate-700 text-lg leading-none"
          >
            ×
          </button>
        </div>

        <div className="px-5 py-2.5 border-b border-slate-200 flex flex-wrap items-center gap-2 text-xs shrink-0">
          <select
            value={siteId}
            onChange={(e) => setSiteId(e.target.value)}
            className="border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
            aria-label={t('工单站点筛选')}
          >
            <option value="">{t('全部站点')}</option>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
            aria-label={t('工单状态筛选')}
          >
            <option value="all">{t('全部状态')}</option>
            {(['open', 'processing', 'resolved', 'closed'] as const).map((s) => (
              <option key={s} value={s}>
                {t(TICKET_STATUS_LABEL[s])}
              </option>
            ))}
          </select>
          <select
            value={assigned}
            onChange={(e) => setAssigned(e.target.value)}
            className="border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
            aria-label={t('工单归属筛选')}
          >
            <option value="all">{t('全部')}</option>
            <option value="mine">{t('我负责的')}</option>
            <option value="unassigned">{t('未指派')}</option>
          </select>
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 ml-auto">
            <span data-testid="ticket-count-all">{t('全部 {count}', { count: counts.all ?? 0 })}</span>
            <span>·</span>
            <span data-testid="ticket-count-open">{t('待处理 {count}', { count: counts.open ?? 0 })}</span>
            <span>·</span>
            <span>{t('处理中 {count}', { count: counts.processing ?? 0 })}</span>
            <button
              type="button"
              onClick={() => void loadList()}
              className="ml-2 px-2 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600"
            >
              {t('刷新')}
            </button>
          </div>
        </div>

        {error && <div className="px-5 py-2 text-xs text-red-600 bg-red-50 border-b border-red-100">{error}</div>}

        <div className="flex-1 flex min-h-0">
          <div className="w-80 border-r border-slate-200 overflow-y-auto shrink-0 divide-y divide-slate-100">
            {loading && <div className="p-4 text-xs text-slate-400">{t('加载中…')}</div>}
            {!loading && tickets.length === 0 && (
              <div className="p-6 text-xs text-slate-400 text-center">{t('暂无工单')}</div>
            )}
            {tickets.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedId(t.id)}
                className={`w-full text-left px-3.5 py-2.5 hover:bg-slate-50 ${
                  selectedId === t.id ? 'bg-blue-50/60' : ''
                }`}
                data-testid={`ticket-row-${t.ticketNo}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-slate-500">#{t.ticketNo}</span>
                  <span
                    className={`text-[11px] px-1.5 py-0.5 rounded ${
                      t.status === 'open'
                        ? 'bg-amber-100 text-amber-800'
                        : t.status === 'processing'
                          ? 'bg-blue-100 text-blue-700'
                          : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {ticketStatusText(t.status)}
                  </span>
                </div>
                <div className="text-xs text-slate-800 truncate mt-1">{t.subject || t.content}</div>
                <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-1.5">
                  <span className="truncate">{t.siteName}</span>
                  <span>·</span>
                  <span className="truncate">{t.assignedAgentName || unassignedText}</span>
                  <span>·</span>
                  <span className="shrink-0">{ticketAgeLabel(t.ageMinutes)}</span>
                </div>
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-5 min-w-0">
            {!selectedId && <div className="text-xs text-slate-400">{t('从左侧选择一个工单查看详情')}</div>}
            {selectedId && detailLoading && <div className="text-xs text-slate-400">{t('加载中…')}</div>}
            {selectedId && detailError && <div className="text-xs text-red-600 mb-3">{detailError}</div>}
            {detail && (
              <div className="space-y-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono text-slate-500">#{detail.ticketNo}</span>
                    <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                      {t(TICKET_SOURCE_LABEL[detail.source] || detail.source)}
                    </span>
                    {notice && <span className="text-[11px] text-emerald-600">{notice}</span>}
                  </div>
                  <div className="text-sm font-semibold text-slate-900 mt-1">{detail.subject}</div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    {t('创建于 {createdAt} · 站点 {siteName}', {
                      createdAt: detail.createdAt,
                      siteName: detail.siteName,
                    })}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800 whitespace-pre-wrap break-words">
                  {detail.content}
                </div>

                <div className="text-xs text-slate-600 space-y-1">
                  <div>
                    {t('联系人：{contact}', {
                      contact: detail.contactName || detail.visitorName || '—',
                    })}
                    {detail.contactPhone ? ` · ${detail.contactPhone}` : ''}
                    {detail.contactEmail ? ` · ${detail.contactEmail}` : ''}
                  </div>
                  <div>
                    {t('关联会话：')}
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenConversation(detail.conversationId);
                      }}
                      className="text-blue-600 hover:underline ml-1"
                      data-testid="ticket-open-conversation"
                    >
                      #{detail.conversationTicketNo}
                    </button>
                  </div>
                  {detail.lastReplyAt && <div>{t('最后回复：{time}', { time: detail.lastReplyAt })}</div>}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">{t('状态')}</label>
                    <select
                      value={detail.status}
                      disabled={patching}
                      onChange={(e) => void patch({ status: e.target.value })}
                      className="w-full border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
                      aria-label={t('工单状态')}
                      data-testid="ticket-status-select"
                    >
                      {(['open', 'processing', 'resolved', 'closed'] as const).map((s) => (
                        <option key={s} value={s}>
                          {t(TICKET_STATUS_LABEL[s])}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">{t('优先级')}</label>
                    <select
                      value={detail.priority}
                      disabled={patching}
                      onChange={(e) => void patch({ priority: e.target.value })}
                      className="w-full border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
                      aria-label={t('工单优先级')}
                      data-testid="ticket-priority-select"
                    >
                      {(['low', 'normal', 'high'] as const).map((p) => (
                        <option key={p} value={p}>
                          {t(TICKET_PRIORITY_LABEL[p])}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">{t('负责人')}</label>
                    <select
                      value={detail.assignedAgentId ?? ''}
                      disabled={patching}
                      onChange={(e) =>
                        void patch({ assignedAgentId: e.target.value ? Number(e.target.value) : null })
                      }
                      className="w-full border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
                      aria-label={t('工单负责人')}
                      data-testid="ticket-assignee-select"
                    >
                      <option value="">{t('未指派')}</option>
                      {agents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.displayName}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <div className="text-xs font-medium text-slate-700 mb-2">{t('跟进备注（仅内部可见）')}</div>
                  <div className="space-y-2">
                    {notes.length === 0 && <div className="text-[11px] text-slate-400">{t('还没有备注')}</div>}
                    {notes.map((n) => (
                      <div key={n.id} className="rounded-lg border border-slate-200 px-3 py-2 text-xs">
                        <div className="text-[11px] text-slate-400 mb-1">
                          {n.agentName || t('客服')} · {n.createdAt}
                        </div>
                        <div className="text-slate-800 whitespace-pre-wrap break-words">{n.content}</div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-2 flex gap-2">
                    <input
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void addNote();
                        }
                      }}
                      placeholder={t('添加备注，回车提交')}
                      className="flex-1 border border-slate-200 rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                      data-testid="ticket-note-input"
                    />
                    <button
                      type="button"
                      disabled={noteSaving || !noteText.trim()}
                      onClick={() => void addNote()}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs disabled:opacity-50"
                      data-testid="ticket-note-submit"
                    >
                      {t('添加')}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

interface VisitorProfileDrawerProps {
  visitorId: number;
  onClose: () => void;
  onOpenConversation: (conversationId: number) => void;
}

function VisitorProfileDrawer({ visitorId, onClose, onOpenConversation }: VisitorProfileDrawerProps) {
  const { t, tApi } = useI18n();
  const [profile, setProfile] = useState<VisitorProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ name: '', email: '', phone: '', note: '' });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveNotice, setSaveNotice] = useState('');

  useDialogBehavior(true, onClose);

  const applyProfile = useCallback((data: VisitorProfileData) => {
    setProfile(data);
    setForm({
      name: data.visitor.name || '',
      email: data.visitor.email || '',
      phone: data.visitor.phone || '',
      note: data.visitor.note || '',
    });
  }, []);

  // 会话切换（visitorId 变化）时重新拉取
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setSaveError('');
    setSaveNotice('');
    void (async () => {
      try {
        const res = await fetch(withBase(`/api/desk/visitors/${visitorId}`));
        const json = (await res.json()) as { ok: boolean; data?: VisitorProfileData; error?: string };
        if (cancelled) return;
        if (!res.ok || !json.ok || !json.data) {
          setError(json.error ? tApi(json.error) : t('加载访客档案失败'));
          setProfile(null);
          return;
        }
        applyProfile(json.data);
      } catch {
        if (!cancelled) setError(t('加载访客档案失败'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visitorId, applyProfile, t, tApi]);

  const save = useCallback(async () => {
    if (!profile || saving) return;
    const v = profile.visitor;
    const patch: { name?: string; email?: string; phone?: string; note?: string } = {};
    if (form.name !== v.name) patch.name = form.name;
    if (form.email !== v.email) patch.email = form.email;
    if (form.phone !== v.phone) patch.phone = form.phone;
    if (form.note !== v.note) patch.note = form.note;
    if (Object.keys(patch).length === 0) {
      setSaveError(t('没有需要更新的字段'));
      setSaveNotice('');
      return;
    }
    setSaving(true);
    setSaveError('');
    setSaveNotice('');
    try {
      const res = await fetch(withBase(`/api/desk/visitors/${visitorId}`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const json = (await res.json()) as { ok: boolean; data?: VisitorProfileData; error?: string };
      if (!res.ok || !json.ok || !json.data) {
        setSaveError(json.error ? tApi(json.error) : t('保存失败'));
        return;
      }
      applyProfile(json.data);
      setSaveNotice(t('已保存'));
    } catch {
      setSaveError(t('保存失败，请稍后重试'));
    } finally {
      setSaving(false);
    }
  }, [profile, saving, form, visitorId, applyProfile, t, tApi]);

  const stats = profile?.stats;
  const statCards: Array<{ key: string; label: string; value: string }> = stats
    ? [
        { key: 'conversationCount', label: t('会话数'), value: String(stats.conversationCount) },
        { key: 'openCount', label: t('未结束'), value: String(stats.openCount) },
        { key: 'resolvedCount', label: t('已解决'), value: String(stats.resolvedCount) },
        { key: 'visitorMessages', label: t('访客消息数'), value: String(stats.visitorMessages) },
        { key: 'agentMessages', label: t('客服消息数'), value: String(stats.agentMessages) },
        {
          key: 'csatAvg',
          label: t('满意度'),
          value: stats.csatAvg === null || stats.csatAvg === undefined ? '—' : Number(stats.csatAvg).toFixed(1),
        },
        { key: 'sessionCount', label: t('访问次数'), value: String(stats.sessionCount) },
        { key: 'pageviewCount', label: t('浏览页数'), value: String(stats.pageviewCount) },
      ]
    : [];

  const pageviews = profile ? [...profile.pageviews].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)) : [];

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-slate-900/40" onClick={onClose} />
      <div
        role="dialog"
        aria-label={t('访客档案')}
        className="relative z-10 h-full w-[440px] max-w-full bg-white shadow-xl flex flex-col"
      >
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="font-semibold text-sm text-slate-900">{t('访客档案')}</div>
          <button
            type="button"
            aria-label={t('关闭访客档案')}
            onClick={onClose}
            className="px-2 py-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {loading && <div className="text-xs text-slate-400">{t('加载中…')}</div>}
          {error && (
            <div className="text-xs px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700">{error}</div>
          )}

          {profile && (
            <>
              {/* 头部 */}
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-full bg-blue-600 text-white flex items-center justify-center font-semibold text-base shrink-0">
                  {(profile.visitor.name || t('访')).slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-slate-900 truncate">
                      {profile.visitor.name || t('匿名访客')}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 shrink-0">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          profile.visitor.isOnline ? 'bg-emerald-500' : 'bg-slate-300'
                        }`}
                      />
                      {profile.visitor.isOnline ? t('在线') : t('离线')}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    <span
                      className="font-semibold text-white px-1.5 py-0.5 rounded mr-1.5"
                      style={{ backgroundColor: profile.visitor.siteColor || '#2563eb' }}
                    >
                      {profile.visitor.siteName}
                    </span>
                    {t('访客 ID {id}', { id: profile.visitor.id })}
                    {profile.visitor.externalUserId ? ` · UID ${profile.visitor.externalUserId}` : ''}
                  </div>
                </div>
              </div>

              {/* 可编辑资料 */}
              <div>
                <h3 className="text-xs font-semibold text-slate-400 uppercase mb-2">{t('资料')}</h3>
                <div className="space-y-2 bg-slate-50 rounded-xl p-3 border border-slate-100">
                  <input
                    aria-label={t('访客姓名')}
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder={t('访客姓名')}
                    className="w-full text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
                  />
                  <input
                    aria-label={t('访客邮箱')}
                    value={form.email}
                    onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                    placeholder={t('邮箱')}
                    className="w-full text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
                  />
                  <input
                    aria-label={t('访客手机')}
                    value={form.phone}
                    onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                    placeholder={t('手机')}
                    className="w-full text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
                  />
                  <textarea
                    aria-label={t('访客备注')}
                    rows={3}
                    value={form.note}
                    onChange={(e) => setForm((p) => ({ ...p, note: e.target.value }))}
                    placeholder={t('备注（仅客服可见）')}
                    className="w-full resize-none text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[11px]">
                      {saveError && <span className="text-rose-600">{saveError}</span>}
                      {!saveError && saveNotice && <span className="text-emerald-600">{saveNotice}</span>}
                    </div>
                    <button
                      type="button"
                      aria-label={t('保存访客资料')}
                      onClick={() => void save()}
                      disabled={saving}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs hover:bg-blue-700 disabled:opacity-50"
                    >
                      {saving ? t('保存中…') : t('保存')}
                    </button>
                  </div>
                </div>
              </div>

              {/* 统计卡片 */}
              <div>
                <h3 className="text-xs font-semibold text-slate-400 uppercase mb-2">{t('统计')}</h3>
                <div className="grid grid-cols-2 gap-2">
                  {statCards.map((s) => (
                    <div
                      key={s.key}
                      data-testid={`profile-stat-${s.key}`}
                      className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2"
                    >
                      <div className="text-[11px] text-slate-400">{s.label}</div>
                      <div className="text-sm font-semibold text-slate-800">{s.value}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* 历史会话 */}
              <div>
                <h3 className="text-xs font-semibold text-slate-400 uppercase mb-2">{t('历史会话')}</h3>
                {profile.conversations.length === 0 && (
                  <div className="text-xs text-slate-400">{t('暂无历史会话')}</div>
                )}
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-100">
                  {profile.conversations.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      data-testid="profile-conversation"
                      data-conversation-id={c.id}
                      onClick={() => onOpenConversation(c.id)}
                      className="w-full text-left px-3 py-2 hover:bg-slate-50 transition"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs text-slate-400">#{c.ticketNo}</span>
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded-full shrink-0 ${
                              c.status === 'resolved' ? 'bg-slate-100 text-slate-500' : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {t(CONV_STATUS_LABEL[c.status] || c.status)}
                          </span>
                        </div>
                        <span className="text-[11px] text-slate-400 shrink-0">{String(c.lastMessageAt || '').slice(5, 16)}</span>
                      </div>
                      <div className="text-xs text-slate-500 truncate mt-0.5">
                        {c.lastMessagePreview || t('(尚无消息)')}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* 最近访问 */}
              <div>
                <h3 className="text-xs font-semibold text-slate-400 uppercase mb-2">{t('最近访问')}</h3>
                {profile.sessions.length === 0 && <div className="text-xs text-slate-400">{t('暂无访问记录')}</div>}
                <div className="space-y-1.5">
                  {profile.sessions.map((s) => (
                    <div key={s.sessionKey} className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-700 truncate">
                          {s.device === 'mobile' ? '📱' : s.device === 'tablet' ? '📲' : '💻'}{' '}
                          {s.browser || t('未知浏览器')} · {s.os || t('未知系统')}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 shrink-0">
                          <span className={`w-2 h-2 rounded-full ${s.isOnline ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                          {s.isOnline ? t('在线') : t('离线')}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 truncate mt-0.5" title={s.referrer}>
                        {t('来源页：{url}', { url: s.referrer || '—' })}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {t('IP {ip} · 开始 {time} · 停留 {duration}', {
                          ip: s.ip || '—',
                          time: String(s.startedAt || '').slice(5, 16),
                          duration: formatDuration(s.onlineSeconds, t),
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* 浏览轨迹（最新在上） */}
              <div>
                <h3 className="text-xs font-semibold text-slate-400 uppercase mb-2">{t('浏览轨迹')}</h3>
                {pageviews.length === 0 && <div className="text-xs text-slate-400">{t('暂无浏览轨迹')}</div>}
                <ol className="space-y-1 border-l-2 border-slate-200 pl-2">
                  {pageviews.map((p, i) => (
                    <li key={`${p.at}-${i}`} className="text-[11px] text-slate-500" title={p.url}>
                      <span className="text-slate-400">{String(p.at || '').slice(5, 16)}</span>{' '}
                      <span className="text-slate-700">{p.title || p.url}</span>
                      <div className="text-slate-400 truncate">{p.url}</div>
                    </li>
                  ))}
                </ol>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

interface ExportDialogProps {
  conversationId: number;
  ticketNo: string;
  onClose: () => void;
}

function ExportDialog({ conversationId, ticketNo, onClose }: ExportDialogProps) {
  const { t, tApi } = useI18n();
  const [mail, setMail] = useState<MailStatus | null>(null);
  const [format, setFormat] = useState<'txt' | 'csv' | 'html'>('txt');
  const [internal, setInternal] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [sendNotice, setSendNotice] = useState('');

  useDialogBehavior(true, onClose);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(withBase('/api/desk/mail'));
        const json = (await res.json()) as { ok: boolean; data?: MailStatus };
        if (!cancelled && json.ok && json.data) setMail(json.data);
      } catch {
        // ignore：保持未配置状态
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [conversationId]);

  const download = useCallback(async () => {
    if (downloading) return;
    setDownloading(true);
    setDownloadError('');
    try {
      const res = await fetch(
        withBase(`/api/desk/conversations/${conversationId}/export?format=${format}&internal=${internal ? '1' : '0'}`),
      );
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        setDownloadError(json.error ? tApi(json.error) : t('导出失败'));
        return;
      }
      const blob = await res.blob();
      const filename =
        parseContentDispositionFilename(res.headers.get('Content-Disposition')) || `${ticketNo}.${format}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setDownloadError(t('导出失败，请稍后重试'));
    } finally {
      setDownloading(false);
    }
  }, [conversationId, format, internal, ticketNo, downloading, t, tApi]);

  const sendEmail = useCallback(async () => {
    if (sending) return;
    setSending(true);
    setSendError('');
    setSendNotice('');
    try {
      const res = await fetch(withBase(`/api/desk/conversations/${conversationId}/export/email`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to,
          format: format === 'csv' ? 'csv' : 'txt',
          internal,
          note,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { sent?: boolean; to?: string[] };
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setSendError(json.error ? tApi(json.error) : t('邮件发送失败'));
        return;
      }
      setSendNotice(t('已发送至 {emails}', { emails: (json.data?.to ?? [to]).join('、') }));
    } catch {
      setSendError(t('邮件发送失败，请稍后重试'));
    } finally {
      setSending(false);
    }
  }, [conversationId, format, internal, note, sending, to, t, tApi]);

  const mailConfigured = mail?.configured === true;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-slate-900/40" onClick={onClose} />
      <div
        role="dialog"
        aria-label={t('导出聊天记录')}
        className="relative z-10 w-[460px] max-w-full rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <div className="font-semibold text-sm text-slate-900">{t('导出聊天记录')}</div>
          <button
            type="button"
            aria-label={t('关闭导出')}
            onClick={onClose}
            className="px-2 py-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            ✕
          </button>
        </div>

        <div className="p-4 space-y-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <select
                aria-label={t('导出格式')}
                value={format}
                onChange={(e) => setFormat(e.target.value as 'txt' | 'csv' | 'html')}
                className="text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-slate-50"
              >
                <option value="txt">{t('文本（txt）')}</option>
                <option value="csv">{t('表格（csv）')}</option>
                <option value="html">{t('网页（html）')}</option>
              </select>
              <button
                type="button"
                aria-label={t('下载聊天记录')}
                onClick={() => void download()}
                disabled={downloading}
                className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs hover:bg-blue-700 disabled:opacity-50"
              >
                {downloading ? t('下载中…') : t('下载')}
              </button>
            </div>
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              <input
                type="checkbox"
                aria-label={t('包含内部备注')}
                checked={internal}
                onChange={(e) => setInternal(e.target.checked)}
              />
              {t('包含内部备注')}
              <span className="text-[11px] text-slate-400">{t('默认不含内部备注，可放心发给客户')}</span>
            </label>
            {downloadError && (
              <div className="text-xs px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700">
                {downloadError}
              </div>
            )}
          </div>

          <div className="border-t border-slate-200 pt-3 space-y-2">
            <div className="text-xs font-semibold text-slate-500">{t('邮件发送')}</div>
            <input
              aria-label={t('收件邮箱')}
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder={t('收件邮箱，多个用逗号分隔')}
              className="w-full text-xs border border-slate-200 rounded-lg px-2.5 py-1.5"
            />
            <textarea
              aria-label={t('邮件附言')}
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t('附言（可选）')}
              className="w-full resize-none text-xs border border-slate-200 rounded-lg px-2.5 py-1.5"
            />
            {mail && !mail.configured && (
              <div
                data-testid="mail-unconfigured"
                className="text-xs px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800"
              >
                {t('邮件服务未配置')}
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px]">
                {sendError && <span className="text-rose-600">{sendError}</span>}
                {!sendError && sendNotice && <span className="text-emerald-600">{sendNotice}</span>}
              </div>
              <button
                type="button"
                aria-label={t('发送邮件')}
                onClick={() => void sendEmail()}
                disabled={sending || !mailConfigured}
                className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs hover:bg-blue-700 disabled:opacity-50"
              >
                {sending ? t('发送中…') : t('发送邮件')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function DeskInner() {
  const { t, tApi } = useI18n();
  const router = useRouter();
  const sp = useSearchParams();
  const initialConvId = Number(sp.get('c') || 0) || null;

  const [me, setMe] = useState<{
    id: number;
    displayName: string;
    role: string;
    status: string;
    avatarUrl?: string;
    showAvatar?: boolean;
  } | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [sites, setSites] = useState<SiteOption[]>([]);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [agents, setAgents] = useState<AgentOption[]>([]);
  const [notice, setNotice] = useState('');
  const [canned, setCanned] = useState<CannedResponse[]>([]);

  const [siteFilter, setSiteFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'open' | 'resolved' | 'all'>('open');
  const [assignedFilter, setAssignedFilter] = useState<'all' | 'mine' | 'unassigned'>('all');
  const [search, setSearch] = useState('');

  const [selectedId, setSelectedId] = useState<number | null>(initialConvId);
  const [activeConv, setActiveConv] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [contextSections, setContextSections] = useState<ContextSection[]>([]);
  const [visitorInfo, setVisitorInfo] = useState<{
    name: string;
    phone: string;
    email: string;
    externalUserId: string | null;
    lastPageUrl: string;
    meta: Record<string, unknown>;
  } | null>(null);

  const [draft, setDraft] = useState('');
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [sseConnected, setSseConnected] = useState(false);

  // ---- V1.5 · 批次 5：表情 / 编辑撤回 / @同事 / 提示音 ----
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingText, setEditingText] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  /** 输入框里 `@` 触发的提及：start = `@` 的下标，query = `@` 后面已敲的字 */
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  /** conversationId -> agentId -> { name, at }：其它客服正在输入（~3 秒无事件自动清） */
  const [agentTypingByConv, setAgentTypingByConv] = useState<
    Record<number, Record<number, { name: string; at: number }>>
  >({});
  /** 提示音开关（localStorage['waachat_desk_sound'] = '0' 表示关闭，默认开） */
  const [soundOn, setSoundOn] = useState(true);
  /** 桌面通知权限（挂载后再读，避免 SSR 不一致） */
  const [desktopPerm, setDesktopPerm] = useState<NotificationPermission | 'unsupported' | null>(null);

  // ---- 实时访客追踪 / Sneak peek ----
  const [leftTab, setLeftTab] = useState<'chats' | 'visitors'>('chats');
  const [visitors, setVisitors] = useState<OnlineVisitor[]>([]);
  const [inviteFor, setInviteFor] = useState<number | null>(null);
  const [inviteText, setInviteText] = useState('');
  const [inviting, setInviting] = useState(false);
  const [expandedVisitor, setExpandedVisitor] = useState<number | null>(null);
  /** conversationId -> 访客正在输入的内容（8 秒内有效） */
  const [typingByConv, setTypingByConv] = useState<Record<number, { text: string; at: number }>>({});
  const [nowTs, setNowTs] = useState(() => Date.now());

  // ---- V1.5 · 批次 6：历史搜索 / 访客档案 / 导出与邮件发送 ----
  const [searchOpen, setSearchOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const closeSearch = useCallback(() => setSearchOpen(false), []);
  const closeProfile = useCallback(() => setProfileOpen(false), []);
  const closeExport = useCallback(() => setExportOpen(false), []);

  // ---- V1.5 · 批次 7：工单面板 / 会话转工单 ----
  const [ticketsOpen, setTicketsOpen] = useState(false);
  const [ticketsFocusId, setTicketsFocusId] = useState<number | null>(null);
  const closeTickets = useCallback(() => setTicketsOpen(false), []);
  /** 把当前会话转成工单（同一会话只会有一张工单，重复调用返回已有那张） */
  const convertToTicket = useCallback(async () => {
    if (!activeConv) return;
    try {
      const res = await fetch(withBase('/api/desk/tickets'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversationId: activeConv.id }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { ticket: TicketItem; created: boolean };
        error?: string;
      };
      if (!res.ok || !json.ok || !json.data) {
        setNotice(json.error ? tApi(json.error) : t('转工单失败'));
        return;
      }
      setNotice(
        json.data.created
          ? t('已创建工单 #{ticketNo}', { ticketNo: json.data.ticket.ticketNo })
          : t('该会话已有工单 #{ticketNo}', { ticketNo: json.data.ticket.ticketNo }),
      );
      setTicketsFocusId(json.data.ticket.id);
      setTicketsOpen(true);
    } catch {
      setNotice(t('转工单失败'));
    }
  }, [activeConv, t, tApi]);
  /** 打开某个会话（复用 `?c=<会话id>` 机制） */
  const openConversation = useCallback(
    (conversationId: number) => {
      setSelectedId(conversationId);
      setLeftTab('chats');
      router.push(`/desk?c=${conversationId}`);
    },
    [router],
  );

  const msgEndRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  /** SSE 回调里要读最新值、又不想让 EventSource 反复重连，所以走 ref */
  const meRef = useRef(me);
  const soundOnRef = useRef(true);
  const conversationsRef = useRef<Conversation[]>([]);
  const activeConvRef = useRef<Conversation | null>(null);
  /** 「我正在输入」上报状态：首次敲键发一次，之后最多每 2s 续一次，停手 3s 发 false */
  const typingRef = useRef<{
    convId: number | null;
    isTyping: boolean;
    lastSentAt: number;
    timer: ReturnType<typeof setTimeout> | null;
  }>({ convId: null, isTyping: false, lastSentAt: 0, timer: null });

  const loadMe = useCallback(async () => {
    const res = await fetch('/api/auth/me');
    const json = (await res.json()) as {
      ok: boolean;
      data?: { agent: typeof me; needsSetup: boolean };
    };
    if (json.data?.needsSetup) {
      router.push('/setup');
      return;
    }
    if (!json.data?.agent) {
      router.push('/login');
      return;
    }
    setMe(json.data.agent);
  }, [router]);

  const loadList = useCallback(async () => {
    const qs = new URLSearchParams();
    if (siteFilter) qs.set('siteId', siteFilter);
    qs.set('status', statusFilter);
    qs.set('assigned', assignedFilter);
    if (search.trim()) qs.set('q', search.trim());
    const res = await fetch(`/api/desk/conversations?${qs.toString()}`);
    if (res.status === 401) {
      router.push('/login');
      return;
    }
    const json = (await res.json()) as {
      ok: boolean;
      data?: {
        conversations: Conversation[];
        sites: SiteOption[];
        tags: Tag[];
        agents: AgentOption[];
      };
    };
    if (json.ok && json.data) {
      setConversations(json.data.conversations);
      setSites(json.data.sites);
      setAllTags(json.data.tags);
      setAgents(json.data.agents);
      const totalUnread = json.data.conversations.reduce((acc, c) => acc + c.unreadAgentCount, 0);
      document.title =
        totalUnread > 0
          ? t('({count}) WaaChat 工作台', { count: totalUnread })
          : t('WaaChat 工作台');
    }
  }, [siteFilter, statusFilter, assignedFilter, search, router, t]);

  const loadDetail = useCallback(async (convId: number) => {
    const [detailRes, ctxRes] = await Promise.all([
      fetch(`/api/desk/conversations/${convId}`),
      fetch(`/api/desk/conversations/${convId}/context`),
    ]);
    const detailJson = (await detailRes.json()) as {
      ok: boolean;
      data?: { conversation: Conversation; messages: Message[]; visitor: typeof visitorInfo };
    };
    if (detailJson.ok && detailJson.data) {
      setActiveConv(detailJson.data.conversation);
      setMessages(detailJson.data.messages);
      setVisitorInfo(detailJson.data.visitor);
      if (detailJson.data.conversation.unreadAgentCount > 0) {
        void fetch(`/api/desk/conversations/${convId}/read`, { method: 'POST' });
      }
      const cannedRes = await fetch(`/api/desk/canned-responses?siteId=${detailJson.data.conversation.siteId}`);
      const cannedJson = (await cannedRes.json()) as { ok: boolean; data?: { items: CannedResponse[] } };
      if (cannedJson.ok && cannedJson.data) setCanned(cannedJson.data.items);
      requestAnimationFrame(() => msgEndRef.current?.scrollIntoView({ behavior: 'smooth' }));
    }
    const ctxJson = (await ctxRes.json()) as { ok: boolean; data?: { sections: ContextSection[] } };
    if (ctxJson.ok && ctxJson.data) {
      setContextSections(ctxJson.data.sections || []);
    }
  }, []);

  const loadVisitors = useCallback(async () => {
    const qs = siteFilter ? `?siteId=${siteFilter}` : '';
    try {
      const res = await fetch(`/api/desk/visitors${qs}`);
      if (res.status === 401) return;
      const json = (await res.json()) as { ok: boolean; data?: { visitors: OnlineVisitor[] } };
      if (json.ok && json.data) setVisitors(json.data.visitors);
    } catch {
      // ignore
    }
  }, [siteFilter]);

  /** V1.5 · 批次 5：把最新的协作人写回当前会话 + 左侧列表 */
  const applyParticipants = useCallback((convId: number, participants: Participant[]) => {
    setActiveConv((prev) => (prev && prev.id === convId ? { ...prev, participants } : prev));
    setConversations((prev) => prev.map((c) => (c.id === convId ? { ...c, participants } : c)));
  }, []);

  /** 客服主动向在线访客发起会话 */
  const inviteVisitor = async (visitorId: number) => {
    const message = inviteText.trim();
    if (!message || inviting) return;
    setInviting(true);
    try {
      const res = await fetch(`/api/desk/visitors/${visitorId}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { conversationId: number; ticketNo: string };
        error?: string;
      };
      if (json.ok && json.data) {
        setInviteFor(null);
        setInviteText('');
        setSelectedId(json.data.conversationId);
        setLeftTab('chats');
        void loadList();
        void loadVisitors();
      }
    } finally {
      setInviting(false);
    }
  };

  useEffect(() => {
    void loadMe();
  }, [loadMe]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (selectedId) void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  // 在线访客：切到「访客」页签时加载 + 15s 轮询兜底（SSE 事件会即时刷新）
  useEffect(() => {
    if (leftTab !== 'visitors') return;
    void loadVisitors();
    const timer = setInterval(() => void loadVisitors(), 15000);
    return () => clearInterval(timer);
  }, [leftTab, loadVisitors]);

  // Sneak peek 过期判定用的时钟（只在有正在输入的内容时才走）
  useEffect(() => {
    if (Object.keys(typingByConv).length === 0) return;
    const timer = setInterval(() => setNowTs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [typingByConv]);

  // Global Desk SSE
  useEffect(() => {
    const es = new EventSource('/api/stream/desk');
    es.addEventListener('connected', () => setSseConnected(true));
    es.onerror = () => setSseConnected(false);

    const onEvent = (ev: Event) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as {
          conversationId?: number;
          payload?: { message?: Message; ticketNo?: string };
        };
        void loadList();

        // V1.5 · 批次 5：访客新消息 → 提示音 + 桌面通知
        // 只在「不是当前正在看的会话」或「页面在后台」时提醒；客服 / 系统消息不响
        const incoming = parsed.payload?.message;
        if (incoming && incoming.senderType === 'visitor') {
          const convId = parsed.conversationId;
          const currentVisible = !!convId && convId === selectedId && document.visibilityState !== 'hidden';
          if (!currentVisible) {
            if (soundOnRef.current) playNotificationBeep();
            if (getDesktopNotificationPermission() === 'granted') {
              const known =
                conversationsRef.current.find((c) => c.id === convId) ??
                (activeConvRef.current && activeConvRef.current.id === convId ? activeConvRef.current : null);
              const visitorName = known?.visitorName || incoming.senderName || t('访客');
              const ticketNo = known?.ticketNo || parsed.payload?.ticketNo || '';
              showDesktopNotification(`${visitorName} · #${ticketNo}`, (incoming.content || '').slice(0, 80));
            }
          }
        }

        if (parsed.conversationId && parsed.conversationId === selectedId) {
          if (parsed.payload?.message) {
            const m = parsed.payload.message;
            setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
            requestAnimationFrame(() => msgEndRef.current?.scrollIntoView({ behavior: 'smooth' }));
            if (m.senderType === 'visitor') {
              void fetch(`/api/desk/conversations/${selectedId}/read`, { method: 'POST' });
            }
          } else {
            void loadDetail(selectedId);
          }
        }
      } catch {
        void loadList();
      }
    };

    es.addEventListener('conversation.created', onEvent);
    es.addEventListener('conversation.updated', onEvent);
    es.addEventListener('message.created', onEvent);

    // V1.5 · 批次 5：消息被编辑 / 撤回 → **按 id 替换**（不是追加）
    const onMessageUpdated = (ev: Event) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as {
          conversationId?: number;
          payload?: { message?: Message };
        };
        const m = parsed.payload?.message;
        if (m) {
          setMessages((prev) => prev.map((x) => (x.id === m.id ? m : x)));
        }
        void loadList();
      } catch {
        void loadList();
      }
    };
    es.addEventListener('message.updated', onMessageUpdated);

    // V1.5 · 批次 5：协作人变化
    const onParticipantsEvent = (ev: Event) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as {
          conversationId?: number;
          payload?: { participants?: Participant[] };
        };
        const participants = parsed.payload?.participants;
        if (parsed.conversationId && Array.isArray(participants)) {
          applyParticipants(parsed.conversationId, participants);
        }
      } catch {
        // ignore
      }
    };
    es.addEventListener('participants.updated', onParticipantsEvent);

    // V1.5 · 批次 5：其它客服正在输入（3 秒无新事件自动清；isTyping:false 立即清）
    const onAgentTyping = (ev: Event) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as {
          conversationId?: number;
          payload?: { agentId?: number; agentName?: string; isTyping?: boolean };
        };
        const convId = parsed.conversationId;
        const p = parsed.payload;
        if (!convId || !p || typeof p.agentId !== 'number') return;
        const agentId = p.agentId;
        if (meRef.current && agentId === meRef.current.id) return;
        const name = p.agentName || t('客服');

        if (p.isTyping === false) {
          setAgentTypingByConv((prev) => {
            const forConv = prev[convId];
            if (!forConv || !(agentId in forConv)) return prev;
            const nextForConv = { ...forConv };
            delete nextForConv[agentId];
            return { ...prev, [convId]: nextForConv };
          });
          return;
        }

        setAgentTypingByConv((prev) => ({
          ...prev,
          [convId]: { ...(prev[convId] ?? {}), [agentId]: { name, at: Date.now() } },
        }));
        setTimeout(() => {
          setAgentTypingByConv((prev) => {
            const forConv = prev[convId];
            const entry = forConv?.[agentId];
            if (!entry || Date.now() - entry.at < 2900) return prev;
            const nextForConv = { ...forConv };
            delete nextForConv[agentId];
            return { ...prev, [convId]: nextForConv };
          });
        }, 3100);
      } catch {
        // ignore
      }
    };
    es.addEventListener('agent.typing', onAgentTyping);

    // V1.5 · 批次 3：客服状态变化 / 排队队列变化 → 刷新列表（接待量、分配结果）
    const onRoutingEvent = () => {
      void loadList();
    };
    es.addEventListener('agent.status', onRoutingEvent);
    es.addEventListener('queue.updated', onRoutingEvent);

    // 访客实时追踪 / Sneak peek
    const onVisitorEvent = (ev: Event) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as {
          conversationId?: number;
          payload?: { text?: string };
        };
        if (parsed.conversationId) {
          const text = (parsed.payload?.text ?? '').slice(0, 500);
          setTypingByConv((prev) => ({ ...prev, [parsed.conversationId!]: { text, at: Date.now() } }));
          setNowTs(Date.now());
        }
      } catch {
        // ignore
      }
      void loadVisitors();
    };
    es.addEventListener('visitor.presence', onVisitorEvent);
    es.addEventListener('visitor.pageview', onVisitorEvent);
    es.addEventListener('visitor.typing', onVisitorEvent);
    es.addEventListener('visitor.left', onVisitorEvent);

    return () => es.close();
  }, [selectedId, loadList, loadDetail, loadVisitors, applyParticipants]);

  // V1.5 · 批次 5：提示音 / 桌面通知的初始状态（放 effect 里读，避免 SSR 不一致）
  useEffect(() => {
    try {
      if (window.localStorage.getItem('waachat_desk_sound') === '0') {
        soundOnRef.current = false;
        setSoundOn(false);
      }
    } catch {
      // ignore
    }
    setDesktopPerm(getDesktopNotificationPermission());
  }, []);

  // SSE 回调里要读最新值的几个 ref
  useEffect(() => {
    meRef.current = me;
  }, [me]);
  useEffect(() => {
    soundOnRef.current = soundOn;
  }, [soundOn]);
  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);
  useEffect(() => {
    activeConvRef.current = activeConv;
  }, [activeConv]);

  // 切换会话：收起浮层、退出编辑态
  useEffect(() => {
    setEmojiOpen(false);
    setInviteOpen(false);
    setMention(null);
    setEditingId(null);
    setEditingText('');
  }, [selectedId]);

  // 切换会话 / 离开页面时，把上一个会话的「正在输入」收掉
  useEffect(() => {
    return () => {
      stopTyping();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  const sendMessage = async (content: string, attachments: Attachment[] = []) => {
    if (!selectedId || sending) return;
    if (!content.trim() && attachments.length === 0) return;
    setSending(true);
    try {
      const res = await fetch(`/api/desk/conversations/${selectedId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, attachments, isInternalNote }),
      });
      const json = (await res.json()) as { ok: boolean; data?: { message: Message } };
      if (json.ok && json.data?.message) {
        setMessages((prev) => (prev.some((x) => x.id === json.data!.message.id) ? prev : [...prev, json.data!.message]));
        setDraft('');
        // V1.5 · 批次 5：消息已发出，立刻告诉访客「我不打字了」
        stopTyping();
        setMention(null);
        setInviteOpen(false);
        setEmojiOpen(false);
        requestAnimationFrame(() => msgEndRef.current?.scrollIntoView({ behavior: 'smooth' }));
      }
    } finally {
      setSending(false);
    }
  };

  const uploadFile = async (file: File) => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/uploads', { method: 'POST', body: fd });
      const json = (await res.json()) as { ok: boolean; data?: Attachment };
      if (json.ok && json.data) await sendMessage('', [json.data]);
    } finally {
      setUploading(false);
    }
  };

  const showNotice = (text: string) => {
    setNotice(text);
    setTimeout(() => setNotice((prev) => (prev === text ? '' : prev)), 5000);
  };

  // ------------------------------------------------------------------
  // V1.5 · 批次 5：客服 → 访客「正在输入」上报
  // ------------------------------------------------------------------
  const postTyping = (convId: number, isTyping: boolean) => {
    void fetch(`/api/desk/conversations/${convId}/typing`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isTyping }),
    }).catch(() => {});
  };

  /** 停手 / 发送 / 清空 / 切会话时调用：立即发一次 isTyping:false（没在打字就不重复发） */
  const stopTyping = () => {
    const st = typingRef.current;
    if (st.timer) {
      clearTimeout(st.timer);
      st.timer = null;
    }
    st.lastSentAt = 0;
    if (st.isTyping && st.convId) {
      st.isTyping = false;
      postTyping(st.convId, false);
    } else {
      st.isTyping = false;
    }
  };

  /** 每次输入框内容变化时调用：有内容且不是内部备注才算「正在输入」 */
  const notifyTyping = (value: string) => {
    if (!selectedId) return;
    const st = typingRef.current;
    if (st.convId !== selectedId) {
      // 换会话了：先把上一个会话的「正在输入」收掉
      if (st.isTyping && st.convId) postTyping(st.convId, false);
      if (st.timer) clearTimeout(st.timer);
      st.convId = selectedId;
      st.isTyping = false;
      st.lastSentAt = 0;
      st.timer = null;
    }
    if (!value || isInternalNote) {
      stopTyping();
      return;
    }
    const now = Date.now();
    if (!st.isTyping || now - st.lastSentAt >= 2000) {
      st.isTyping = true;
      st.lastSentAt = now;
      postTyping(selectedId, true);
    }
    if (st.timer) clearTimeout(st.timer);
    st.timer = setTimeout(() => {
      st.isTyping = false;
      st.lastSentAt = 0;
      st.timer = null;
      postTyping(selectedId, false);
    }, 3000);
  };

  // ------------------------------------------------------------------
  // V1.5 · 批次 5：表情面板 —— 插到光标处
  // ------------------------------------------------------------------
  const insertEmoji = (emoji: string) => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? draft.length;
    const end = el?.selectionEnd ?? draft.length;
    const next = `${draft.slice(0, start)}${emoji}${draft.slice(end)}`;
    setDraft(next);
    notifyTyping(next);
    setEmojiOpen(false);
    const pos = start + emoji.length;
    requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (!ta) return;
      ta.focus();
      ta.setSelectionRange(pos, pos);
    });
  };

  // ------------------------------------------------------------------
  // V1.5 · 批次 5：消息编辑 / 撤回（服务端还会再校验一遍归属、来源与 15 分钟时间窗）
  // ------------------------------------------------------------------
  const patchMessage = async (msgId: number, body: { action: 'edit' | 'recall'; content?: string }) => {
    if (!selectedId) return null;
    const res = await fetch(`/api/desk/conversations/${selectedId}/messages/${msgId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({ ok: false, error: t('操作失败') }))) as {
      ok: boolean;
      data?: { message?: Message };
      error?: string;
    };
    if (!json.ok || !json.data?.message) {
      showNotice(json.error ? tApi(json.error) : t('操作失败'));
      return null;
    }
    const updated = json.data.message;
    setMessages((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
    void loadList();
    return updated;
  };

  const saveEdit = async (msgId: number) => {
    const updated = await patchMessage(msgId, { action: 'edit', content: editingText });
    if (updated) {
      setEditingId(null);
      setEditingText('');
    }
  };

  const recallMessage = async (msgId: number) => {
    const updated = await patchMessage(msgId, { action: 'recall' });
    if (updated && editingId === msgId) {
      setEditingId(null);
      setEditingText('');
    }
  };

  // ------------------------------------------------------------------
  // V1.5 · 批次 5：@同事 / 协作人
  // ------------------------------------------------------------------
  const inviteColleague = async (agentId: number) => {
    if (!selectedId) return;
    const res = await fetch(`/api/desk/conversations/${selectedId}/participants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agentId }),
    });
    const json = (await res.json().catch(() => ({ ok: false, error: t('邀请失败') }))) as {
      ok: boolean;
      data?: { participants?: Participant[]; added?: boolean };
      error?: string;
    };
    if (!json.ok) {
      showNotice(json.error ? tApi(json.error) : t('邀请失败'));
      return;
    }
    const participants = json.data?.participants;
    if (Array.isArray(participants)) applyParticipants(selectedId, participants);
    // 只邀请、不往访客可见的输入框里插字：把用来唤起面板的 `@xxx` 去掉
    if (mention) {
      const { start, query } = mention;
      setDraft((prev) => {
        const s = Math.max(0, Math.min(start, prev.length));
        const e = Math.min(prev.length, s + 1 + query.length);
        return `${prev.slice(0, s)}${prev.slice(e)}`;
      });
    }
    setMention(null);
    setInviteOpen(false);
    void loadList();
  };

  const removeColleague = async (agentId: number) => {
    if (!selectedId) return;
    const res = await fetch(`/api/desk/conversations/${selectedId}/participants?agentId=${agentId}`, {
      method: 'DELETE',
    });
    const json = (await res.json().catch(() => ({ ok: false, error: t('移出协作人失败') }))) as {
      ok: boolean;
      data?: { participants?: Participant[]; removed?: boolean };
      error?: string;
    };
    if (!json.ok) {
      showNotice(json.error ? tApi(json.error) : t('移出协作人失败'));
      return;
    }
    const participants = json.data?.participants;
    if (Array.isArray(participants)) applyParticipants(selectedId, participants);
    void loadList();
  };

  // ------------------------------------------------------------------
  // V1.5 · 批次 5：提示音 / 桌面通知
  // ------------------------------------------------------------------
  const toggleSound = () => {
    setSoundOn((prev) => {
      const next = !prev;
      soundOnRef.current = next;
      try {
        window.localStorage.setItem('waachat_desk_sound', next ? '1' : '0');
      } catch {
        // 隐私模式下写不进去就算了
      }
      return next;
    });
  };

  const askDesktopNotification = async () => {
    const perm = await requestDesktopNotificationPermission();
    setDesktopPerm(perm);
  };

  const claimOrTransfer = async (agentId?: number) => {
    if (!selectedId) return;
    const res = await fetch(`/api/desk/conversations/${selectedId}/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agentId }),
    });
    const json = (await res.json().catch(() => ({ ok: false }))) as { ok: boolean; error?: string };
    if (!json.ok) {
      // V1.5 · 批次 3：接待量已满 / 会话刚被别人接走
      showNotice(json.error ? tApi(json.error) : t('接单失败'));
      void loadList();
      return;
    }
    void loadDetail(selectedId);
    void loadList();
  };

  const changeStatus = async (status: 'active' | 'resolved') => {
    if (!selectedId) return;
    await fetch(`/api/desk/conversations/${selectedId}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    void loadDetail(selectedId);
    void loadList();
  };

  const toggleTag = async (tagId: number, attached: boolean) => {
    if (!selectedId) return;
    await fetch(`/api/desk/conversations/${selectedId}/tags`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tagId, attach: !attached }),
    });
    void loadDetail(selectedId);
    void loadList();
  };

  const updateMyStatus = async (status: string) => {
    const res = await fetch('/api/auth/status', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    const json = (await res.json()) as { ok: boolean; data?: { agent: typeof me } };
    if (json.ok && json.data?.agent) setMe(json.data.agent);
  };

  const slashMatch = draft.startsWith('/') ? draft.slice(1).toLowerCase() : null;
  const slashCandidates =
    slashMatch !== null
      ? canned.filter(
          (c) =>
            c.shortcut.toLowerCase().includes(slashMatch) ||
            c.title.toLowerCase().includes(slashMatch) ||
            c.content.toLowerCase().includes(slashMatch),
        )
      : [];

  // V1.5 · 批次 3：我的实时接待量 + 当前会话所属站点的分配方式
  const myLoad = me ? agents.find((a) => a.id === me.id) : undefined;
  const activeSite = activeConv ? sites.find((s) => s.id === activeConv.siteId) : undefined;
  const productCardSize = activeSite?.productCardSize || 'auto';
  const productCardCustomWidth = activeSite?.productCardWidth;
  const productCardImageRatio = activeSite?.productCardImageRatio || 'auto';

  // Sneak peek：当前会话里访客正在输入的内容（8 秒内有效）
  const activeTyping = selectedId ? typingByConv[selectedId] : undefined;
  const visitorTypingFresh = !!activeTyping && nowTs - activeTyping.at < 8000;
  const peekText = visitorTypingFresh ? activeTyping!.text : '';

  // V1.5 · 批次 5：其它客服正在输入（过期的条目由事件里的定时器清掉）
  const otherTypingNames = selectedId ? Object.values(agentTypingByConv[selectedId] ?? {}).map((e) => e.name) : [];

  // V1.5 · 批次 5：可邀请的同事（不含自己 / 负责人 / 已在会话里的协作人）
  const participants = activeConv?.participants ?? [];
  const inviteCandidates = activeConv
    ? agents.filter(
        (a) =>
          a.id !== me?.id &&
          a.id !== activeConv.assignedAgentId &&
          !participants.some((p) => p.agentId === a.id) &&
          (!mention?.query || a.displayName.toLowerCase().includes(mention.query.toLowerCase())),
      )
    : [];
  const canManageParticipants = !!me && (activeConv?.assignedAgentId === me.id || me.role === 'owner' || me.role === 'admin');

  return (
    <div className="h-screen flex flex-col bg-slate-50 overflow-hidden">
      {/* Top Bar — 现代清爽 SaaS 浅色顶栏 */}
      <header className="h-14 bg-white/95 backdrop-blur border-b border-slate-200/90 px-4 flex items-center justify-between shrink-0 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex items-center gap-3.5">
          <div className="flex items-center gap-2.5 font-bold text-sm text-slate-900">
            <BrandLogo size={28} className="rounded-lg" />
            <span className="tracking-tight">{t('WaaChat 工作台')}</span>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-0.5 rounded-full border ${
              sseConnected
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                : 'bg-amber-50 text-amber-700 border-amber-200/80'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${sseConnected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
            {sseConnected ? t('实时已连接') : t('重连中…')}
          </span>
        </div>
        <div className="flex items-center gap-2.5 text-xs">
          {notice && (
            <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-medium">
              {notice}
            </span>
          )}
          {me && myLoad && (
            <span
              className={`px-2.5 py-1 rounded-lg border font-medium ${
                myLoad.openCount >= myLoad.maxConcurrentChats
                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                  : 'bg-slate-50 text-slate-600 border-slate-200/80'
              }`}
              title={t('当前接待中的会话数 / 接待上限')}
            >
              {t('接待中 {open}/{max}', { open: myLoad.openCount, max: myLoad.maxConcurrentChats })}
            </span>
          )}
          {me && (
            <select
              value={me.status}
              onChange={(e) => void updateMyStatus(e.target.value)}
              className="bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="online">{t('🟢 在线')}</option>
              <option value="away">{t('🟡 暂离')}</option>
              <option value="offline">{t('⚫ 离线')}</option>
            </select>
          )}
          {/* V1.5 · 批次 5：提示音 / 桌面通知 */}
          <button
            type="button"
            aria-label={t('消息提示音')}
            aria-pressed={soundOn}
            onClick={toggleSound}
            title={soundOn ? t('新访客消息会响提示音（点击关闭）') : t('提示音已关闭（点击开启）')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border transition-colors ${
              soundOn
                ? 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                : 'bg-slate-50 text-slate-400 border-slate-200/80 hover:bg-slate-100'
            }`}
          >
            {soundOn ? <IconBell size={14} className="text-blue-600" /> : <IconBellOff size={14} />}
            <span>{soundOn ? t('🔔 提示音：开') : t('🔕 提示音：关')}</span>
          </button>
          {desktopPerm !== null && desktopPerm !== 'granted' && (
            <button
              type="button"
              aria-label={t('开启桌面通知')}
              onClick={() => void askDesktopNotification()}
              title={t('浏览器授权后，访客消息会在后台弹出桌面通知')}
              className="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200/80 text-blue-700 font-medium transition-colors"
            >
              {t('开启桌面通知')}
            </button>
          )}
          <span
            className="flex items-center gap-1.5 pl-2 border-l border-slate-200 text-slate-700 font-medium"
            data-testid="desk-me-avatar"
          >
            {me && (
              <AgentAvatar
                name={me.displayName}
                url={me.avatarUrl}
                show={me.showAvatar !== false}
                size={resolveAvatarSize(activeSite?.agentAvatarSize, 26)}
              />
            )}
            <span>{me?.displayName}</span>
          </span>
          <LanguageSwitcher />
          {(me?.role === 'owner' || me?.role === 'admin') && (
            <Link
              href="/admin"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-medium transition-colors shadow-xs"
            >
              <IconSettings size={13} />
              <span>{t('独立后台配置')}</span>
            </Link>
          )}
          <button
            onClick={async () => {
              await fetch('/api/auth/logout', { method: 'POST' });
              router.push('/login');
            }}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors"
          >
            <IconLogOut size={14} />
            <span>{t('退出')}</span>
          </button>
        </div>
      </header>

      {/* Main 3 Columns */}
      <div className="flex-1 flex min-h-0">
        {/* Left: Conversation List */}
        <aside className="w-80 bg-white border-r border-slate-200 flex flex-col shrink-0">
          <div className="flex border-b border-slate-200 text-xs shrink-0">
            <button
              onClick={() => setLeftTab('chats')}
              className={`flex-1 py-2.5 font-medium border-b-2 transition ${
                leftTab === 'chats'
                  ? 'border-blue-600 text-blue-600 bg-blue-50/40'
                  : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              {t('会话 ({count})', { count: conversations.length })}
            </button>
            <button
              onClick={() => setLeftTab('visitors')}
              className={`flex-1 py-2.5 font-medium border-b-2 transition ${
                leftTab === 'visitors'
                  ? 'border-blue-600 text-blue-600 bg-blue-50/40'
                  : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              {t('在线访客 ({count})', { count: visitors.length })}
            </button>
          </div>

          {leftTab === 'chats' && (
            <>
          {/* V1.5 · 批次 6：历史搜索入口 / 批次 7：工单入口 */}
          <div className="px-3 pt-3 shrink-0 flex gap-2">
            <button
              type="button"
              aria-label={t('历史搜索')}
              onClick={() => setSearchOpen(true)}
              className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-700 hover:bg-slate-100 flex items-center justify-center gap-1.5"
            >
              <span aria-hidden="true">🔍</span>
              {t('历史搜索')}
            </button>
            <button
              type="button"
              aria-label={t('工单')}
              onClick={() => {
                setTicketsFocusId(null);
                setTicketsOpen(true);
              }}
              className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-700 hover:bg-slate-100 flex items-center justify-center gap-1.5"
              data-testid="open-tickets"
            >
              <span aria-hidden="true">🗂️</span>
              {t('工单')}
            </button>
          </div>
          <div className="p-3 border-b border-slate-200 space-y-2">
            <div className="flex gap-2">
              <select
                value={siteFilter}
                onChange={(e) => setSiteFilter(e.target.value)}
                className="flex-1 text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-slate-50"
              >
                <option value="">{t('全部站点 ({count})', { count: sites.length })}</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'open' | 'resolved' | 'all')}
                className="text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-slate-50"
              >
                <option value="open">{t('进行中')}</option>
                <option value="resolved">{t('已解决')}</option>
                <option value="all">{t('全部')}</option>
              </select>
            </div>
            <div className="flex gap-1 bg-slate-100 p-0.5 rounded-lg text-xs">
              {(
                [
                  ['all', '全部'],
                  ['unassigned', '待接单'],
                  ['mine', '我负责的'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => setAssignedFilter(k)}
                  className={`flex-1 py-1 rounded-md font-medium ${
                    assignedFilter === k ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {t(label)}
                </button>
              ))}
            </div>
            <input
              className="w-full text-xs border border-slate-200 rounded-lg px-2.5 py-1.5"
              placeholder={t('搜索单号 / 访客 / 消息…')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {conversations.length === 0 && (
              <div className="p-8 text-center text-xs text-slate-400">{t('暂无符合条件的会话')}</div>
            )}
            {conversations.map((c) => {
              const selected = c.id === selectedId;
              return (
                <button
                  key={c.id}
                  onClick={() => setSelectedId(c.id)}
                  className={`w-full text-left p-3 hover:bg-slate-50 transition ${
                    selected ? 'bg-blue-50/70 border-l-3 border-l-blue-600' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="text-[10px] font-semibold text-white px-1.5 py-0.5 rounded shrink-0"
                        style={{ backgroundColor: c.siteColor }}
                      >
                        {c.siteName}
                      </span>
                      <span className="font-medium text-sm text-slate-900 truncate">{c.visitorName}</span>
                    </div>
                    {c.unreadAgentCount > 0 && (
                      <span className="bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                        {c.unreadAgentCount}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 truncate mb-1">
                    {c.lastMessagePreview || t('(尚无消息)')}
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>
                      #{c.ticketNo} · {c.assignedAgentName || t('未认领')}
                    </span>
                    <span>{c.lastMessageAt.slice(5, 16)}</span>
                  </div>
                </button>
              );
            })}
          </div>
            </>
          )}

          {leftTab === 'visitors' && (
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {visitors.length === 0 && (
                <div className="p-8 text-center text-xs text-slate-400">
                  {t('当前没有在线访客')}
                  <div className="mt-1 text-[11px]">{t('访客打开网站后约 20 秒内会出现在这里')}</div>
                </div>
              )}
              {visitors.map((v) => {
                const live = v.openConversationId ? typingByConv[v.openConversationId] : undefined;
                const peek =
                  live && nowTs - live.at < 8000 && live.text ? live.text : v.typingText;
                const expanded = expandedVisitor === v.visitorId;
                return (
                  <div key={v.visitorId} className="p-3 hover:bg-slate-50 transition">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                        <span className="text-[10px] font-semibold text-white px-1.5 py-0.5 rounded shrink-0 bg-slate-600">
                          {v.siteName}
                        </span>
                        <span className="font-medium text-sm text-slate-900 truncate">
                          {v.name || t('匿名访客')}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400 shrink-0">{formatDuration(v.onlineSeconds, t)}</span>
                    </div>

                    <div className="text-xs text-slate-500 truncate">
                      {v.device === 'mobile' ? '📱' : v.device === 'tablet' ? '📲' : '💻'}{' '}
                      {v.browser || t('未知浏览器')} · {v.os || t('未知系统')}
                      {v.tabs > 1 ? ` · ${t('{tabs} 个标签页', { tabs: v.tabs })}` : ''}
                      {v.externalUserId ? ` · UID ${v.externalUserId}` : ''}
                    </div>

                    {v.pageUrl && (
                      <div className="text-xs text-slate-600 truncate mt-0.5" title={v.pageUrl}>
                        {t('正在看：')}
                        <a href={v.pageUrl} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">
                          {v.pageTitle || v.pageUrl}
                        </a>
                      </div>
                    )}
                    {v.referrer && (
                      <div className="text-[11px] text-slate-400 truncate" title={v.referrer}>
                        {t('来源：{referrer}', { referrer: v.referrer })}
                      </div>
                    )}

                    {peek && (
                      <div className="mt-1.5 px-2 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                        <span className="font-semibold">{t('正在输入：')}</span>
                        <span className="break-words">{peek}</span>
                      </div>
                    )}

                    {v.openConversationId && (
                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                        <span>
                          {t('会话 #{ticketNo}（{status}）', {
                            ticketNo: v.openTicketNo,
                            status:
                              v.openStatus === 'active'
                                ? t('接待中')
                                : v.openStatus === 'queued'
                                  ? t('排队中')
                                  : t('留言中'),
                          })}
                        </span>
                        <button
                          onClick={() => {
                            setSelectedId(v.openConversationId);
                            setLeftTab('chats');
                          }}
                          className="text-blue-600 hover:underline"
                        >
                          {t('打开会话')}
                        </button>
                      </div>
                    )}

                    <div className="mt-2 flex items-center gap-2">
                      <button
                        onClick={() => {
                          setInviteFor(inviteFor === v.visitorId ? null : v.visitorId);
                          setInviteText('');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-xs hover:bg-blue-700"
                      >
                        {v.openConversationId ? t('主动发消息') : t('主动发起会话')}
                      </button>
                      <button
                        onClick={() => setExpandedVisitor(expanded ? null : v.visitorId)}
                        className="px-2 py-1 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-100"
                      >
                        {expanded ? t('收起轨迹') : t('浏览轨迹')}
                      </button>
                    </div>

                    {inviteFor === v.visitorId && (
                      <div className="mt-2 space-y-1.5">
                        <textarea
                          rows={2}
                          value={inviteText}
                          onChange={(e) => setInviteText(e.target.value)}
                          placeholder={t('打个招呼，例如：您好，需要帮忙吗？')}
                          className="w-full resize-none rounded-lg border border-slate-200 px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault();
                              void inviteVisitor(v.visitorId);
                            }
                          }}
                        />
                        <div className="flex justify-end gap-1.5">
                          <button
                            onClick={() => setInviteFor(null)}
                            className="px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 rounded-md"
                          >
                            {t('取消')}
                          </button>
                          <button
                            disabled={inviting || !inviteText.trim()}
                            onClick={() => void inviteVisitor(v.visitorId)}
                            className="px-3 py-1 text-xs rounded-md bg-blue-600 text-white disabled:opacity-50"
                          >
                            {inviting ? t('发送中…') : t('发送')}
                          </button>
                        </div>
                      </div>
                    )}

                    {expanded && (
                      <ol className="mt-2 space-y-1 border-l-2 border-slate-200 pl-2">
                        {v.recentPages.length === 0 && <li className="text-[11px] text-slate-400">{t('暂无轨迹')}</li>}
                        {v.recentPages.map((p, i) => (
                          <li key={i} className="text-[11px] text-slate-500 truncate" title={p.url}>
                            <span className="text-slate-400">{p.at.slice(11, 16)}</span> {p.title || p.url}
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </aside>

        {/* Middle: Chat Area */}
        <main className="flex-1 flex flex-col min-w-0 bg-slate-50">
          {!activeConv ? (
            <div className="flex-1 flex flex-col items-center justify-center text-slate-400 text-sm gap-2">
              <div className="text-3xl">💬</div>
              <div>{t('从左侧选择一个会话开始实时接待')}</div>
            </div>
          ) : (
            <>
              <div className="min-h-14 py-1.5 bg-white border-b border-slate-200 px-4 flex items-center justify-between gap-3 shrink-0">
                <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                  <span
                    className="text-xs font-semibold text-white px-2 py-0.5 rounded"
                    style={{ backgroundColor: activeConv.siteColor }}
                  >
                    {activeConv.siteName}
                  </span>
                  <span className="font-semibold text-slate-900 truncate">{activeConv.visitorName}</span>
                  <span className="text-xs text-slate-400">#{activeConv.ticketNo}</span>
                  <span
                    className={`text-[11px] px-2 py-0.5 rounded-full ${
                      activeConv.status === 'resolved'
                        ? 'bg-slate-100 text-slate-500'
                        : 'bg-emerald-50 text-emerald-700'
                    }`}
                  >
                    {activeConv.status === 'resolved'
                      ? t('已解决')
                      : activeConv.assignedAgentName
                        ? t('接待中: {name}', { name: activeConv.assignedAgentName })
                        : t('待接单')}
                  </span>
                  {activeSite && activeConv.status !== 'resolved' && (
                    <span
                      className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-500"
                      title={
                        activeSite.autoTransferSec > 0
                          ? t('接单后 {sec} 秒无首响会自动转给其他在线客服', {
                              sec: activeSite.autoTransferSec,
                            })
                          : t('未开启超时自动转接')
                      }
                    >
                      {t(ROUTING_MODE_LABEL[activeSite.routingMode] || '手动接单')}
                      {activeSite.autoTransferSec > 0 ? ` · ${t('{sec}s 转接', { sec: activeSite.autoTransferSec })}` : ''}
                    </span>
                  )}
                  {/* V1.5 · 批次 5：协作人 */}
                  {participants.length > 0 &&
                    participants.map((p) => {
                      const canRemove = p.agentId === me?.id || canManageParticipants;
                      return (
                        <span
                          key={p.agentId}
                          className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200"
                        >
                          {t('协作人：{name}', { name: p.displayName })}
                          {canRemove && (
                            <button
                              type="button"
                              aria-label={t('移出协作人 {name}', { name: p.displayName })}
                              onClick={() => void removeColleague(p.agentId)}
                              className="text-blue-400 hover:text-blue-700 leading-none"
                              title={p.agentId === me?.id ? t('退出协作') : t('移出协作人')}
                            >
                              ×
                            </button>
                          )}
                        </span>
                      );
                    })}
                </div>
                <div className="flex items-center gap-2 text-xs shrink-0">
                  {/* V1.5 · 批次 6：访客档案 / 导出聊天记录 */}
                  <button
                    type="button"
                    aria-label={t('访客档案')}
                    onClick={() => setProfileOpen(true)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700"
                  >
                    {t('访客档案')}
                  </button>
                  <button
                    type="button"
                    aria-label={t('导出聊天记录')}
                    onClick={() => setExportOpen(true)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700"
                  >
                    {t('导出聊天记录')}
                  </button>
                  {/* V1.5 · 批次 7：会话转工单 */}
                  <button
                    type="button"
                    aria-label={t('转工单')}
                    onClick={() => void convertToTicket()}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700"
                    data-testid="convert-to-ticket"
                  >
                    {t('转工单')}
                  </button>
                  {/* V1.5 · 批次 5：邀请同事（输入框里敲 @ 也会弹出同一个面板） */}
                  <div className="relative">
                    <button
                      type="button"
                      aria-label={t('邀请同事')}
                      aria-expanded={inviteOpen}
                      onClick={() => {
                        setMention(null);
                        setInviteOpen((v) => !v);
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700"
                    >
                      {t('@ 邀请同事')}
                    </button>
                    {inviteOpen && (
                      <div className="absolute right-0 top-full mt-1 z-30 w-56 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg divide-y divide-slate-100">
                        <div className="px-3 py-1.5 text-[11px] text-slate-400">
                          {t('邀请同事一起接待（不改变负责人）')}
                        </div>
                        {inviteCandidates.length === 0 && (
                          <div className="px-3 py-2 text-xs text-slate-400">{t('没有可邀请的同事')}</div>
                        )}
                        {inviteCandidates.map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => void inviteColleague(a.id)}
                            className="w-full text-left px-3 py-2 hover:bg-blue-50 text-xs flex items-center justify-between gap-2"
                          >
                            <span className="font-medium text-slate-800 truncate">{a.displayName}</span>
                            <span className="text-[11px] text-slate-400 shrink-0">
                              {t(AGENT_STATUS_LABEL[a.status] || a.status)}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  {activeConv.assignedAgentId !== me?.id && (
                    <button
                      onClick={() => void claimOrTransfer()}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700"
                    >
                      {t('接单')}
                    </button>
                  )}
                  <select
                    value={activeConv.assignedAgentId || ''}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (v) void claimOrTransfer(v);
                    }}
                    className="border border-slate-200 rounded-lg px-2 py-1.5 bg-white text-xs"
                  >
                    <option value="">{t('转接客服…')}</option>
                    {agents.map((a) => {
                      const full = a.openCount >= a.maxConcurrentChats;
                      return (
                        <option key={a.id} value={a.id} disabled={full}>
                          {t('{name}（{status} · {load}{full}）', {
                            name: a.displayName,
                            status: t(AGENT_STATUS_LABEL[a.status] || a.status),
                            load: `${a.openCount}/${a.maxConcurrentChats}`,
                            full: full ? t(' 已满') : '',
                          })}
                        </option>
                      );
                    })}
                  </select>
                  {activeConv.status !== 'resolved' ? (
                    <button
                      onClick={() => void changeStatus('resolved')}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700"
                    >
                      {t('标记已解决')}
                    </button>
                  ) : (
                    <button
                      onClick={() => void changeStatus('active')}
                      className="px-3 py-1.5 rounded-lg border border-blue-200 text-blue-600 hover:bg-blue-50"
                    >
                      {t('重新打开')}
                    </button>
                  )}
                </div>
              </div>

              {/* Messages */}
              <div
                className="flex-1 overflow-y-auto p-4 space-y-3"
                style={{ containerType: 'inline-size' }}
              >
                {messages.map((m) => {
                  const isAgent = m.senderType === 'agent';
                  const isBot = m.senderType === 'bot';
                  // V1.5 · 批次 5：编辑 / 撤回（只有自己在工作台发的、还没撤回的消息）
                  const recalled = !!m.recalledAt;
                  const mine =
                    isAgent && !!me && m.senderId === String(me.id) && m.source === 'desk' && !recalled;
                  const canEdit = mine && m.msgType === 'text' && (m.attachments?.length ?? 0) === 0;
                  const isEditing = editingId === m.id;
                  return (
                    <div
                      key={m.id}
                      // 头像与「昵称 · 时间」同一行（顶部对齐），不再贴到气泡底部
                      className={`group flex items-start gap-2 ${isAgent ? 'flex-row-reverse' : ''}`}
                    >
                      {(isAgent || isBot) && (
                        <AgentAvatar
                          name={m.senderName}
                          url={isBot ? resolveBotAvatarUrl(activeSite?.botAvatarUrl) : m.senderAvatarUrl}
                          show={isBot || m.senderShowAvatar !== false}
                          size={
                            isBot
                              ? resolveAvatarSize(activeSite?.botAvatarSize, 30)
                              : resolveAvatarSize(activeSite?.agentAvatarSize, 30)
                          }
                        />
                      )}
                      <div className={`flex flex-col w-full min-w-0 ${isAgent ? 'items-end' : 'items-start'}`}>
                      <div className="text-[11px] text-slate-400 mb-1 flex items-center gap-1.5">
                        <span>{m.senderName}</span>
                        {isBot && (
                          <span className="px-1.5 py-0.2 rounded bg-blue-50 text-blue-600 text-[10px]">
                            {t('机器人')}
                          </span>
                        )}
                        <span className="px-1.5 py-0.2 rounded bg-slate-200/70 text-slate-600 text-[10px]">
                          {t(SOURCE_LABEL[m.source] || m.source)}
                        </span>
                        {m.isInternalNote && (
                          <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[10px]">
                            {t('内部备注（访客不可见）')}
                          </span>
                        )}
                        <span>{m.createdAt.slice(5, 16)}</span>
                        {m.editedAt && !recalled && (
                          <span className="text-[10px] text-slate-400">{t('（已编辑）')}</span>
                        )}
                        {mine && !isEditing && (
                          <span className="flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity">
                            {canEdit && (
                              <button
                                type="button"
                                aria-label={t('编辑消息')}
                                onClick={() => {
                                  setEditingId(m.id);
                                  setEditingText(m.content);
                                }}
                                className="px-1 py-0.5 rounded text-[10px] text-slate-500 hover:bg-slate-200/70 hover:text-slate-700"
                              >
                                {t('编辑')}
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label={t('撤回消息')}
                              onClick={() => void recallMessage(m.id)}
                              className="px-1 py-0.5 rounded text-[10px] text-slate-500 hover:bg-rose-100 hover:text-rose-700"
                            >
                              {t('撤回')}
                            </button>
                          </span>
                        )}
                      </div>
                      {recalled ? (
                        <div className="text-xs italic text-slate-400 px-1 py-1">{t('该消息已撤回')}</div>
                      ) : isEditing ? (
                        <div className="w-full max-w-[75%]">
                          <textarea
                            value={editingText}
                            aria-label={t('编辑消息内容')}
                            onChange={(e) => setEditingText(e.target.value)}
                            rows={3}
                            autoFocus
                            className="w-full rounded-xl border border-blue-300 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-200"
                          />
                          <div className="flex justify-end gap-1.5 mt-1">
                            <button
                              type="button"
                              aria-label={t('取消编辑')}
                              onClick={() => {
                                setEditingId(null);
                                setEditingText('');
                              }}
                              className="px-2 py-1 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-100"
                            >
                              {t('取消')}
                            </button>
                            <button
                              type="button"
                              aria-label={t('保存编辑')}
                              onClick={() => void saveEdit(m.id)}
                              className="px-2 py-1 rounded-lg bg-blue-600 text-white text-xs hover:bg-blue-700"
                            >
                              {t('保存')}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div
                          className={`max-w-[75%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap break-words ${
                            m.isInternalNote
                              ? 'bg-amber-50 border border-amber-200 text-amber-950'
                              : isAgent
                                ? 'bg-blue-600 text-white rounded-tr-sm'
                                : 'bg-white border border-slate-200 text-slate-800 rounded-tl-sm'
                          }`}
                        >
                          {m.content && <div>{m.content}</div>}
                          {m.attachments?.map((att, idx) => (
                            <div key={idx} className="mt-1.5">
                              {att.handoff ? (
                                <span className="text-[11px] text-slate-400">{t('转人工客服')}</span>
                              ) : att.productCard ? (
                                <ProductCardView
                                  card={att.productCard}
                                  size={productCardSize}
                                  customWidth={productCardCustomWidth}
                                  autoWidth={
                                    isAgent
                                      ? `min(calc(75cqw - 59px), ${PRODUCT_CARD_AUTO_MAX_WIDTH}px)`
                                      : `min(calc(75cqw - 30px), ${PRODUCT_CARD_AUTO_MAX_WIDTH}px)`
                                  }
                                  defaultImageRatio={productCardImageRatio}
                                />
                              ) : att.quickReplies && att.quickReplies.length > 0 ? (
                                <QuickRepliesView options={att.quickReplies} />
                              ) : att.mime.startsWith('image/') ? (
                                <a href={withBase(att.url)} target="_blank" rel="noreferrer">
                                  <img src={withBase(att.url)} alt={att.name} className="max-w-[260px] rounded-lg" />
                                </a>
                              ) : (
                                <a href={withBase(att.url)} target="_blank" rel="noreferrer" className="underline text-xs">
                                  📎 {att.name}
                                </a>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                      </div>
                    </div>
                  );
                })}
                <div ref={msgEndRef} />
              </div>

              {/* Sneak peek：访客正在输入（8 秒内有效） */}
              {visitorTypingFresh && (
                <div className="px-4 py-1.5 bg-amber-50 border-t border-amber-200 text-xs text-amber-900 flex items-center gap-2 shrink-0">
                  <span className="font-semibold shrink-0">{t('访客正在输入…')}</span>
                  {peekText && <span className="truncate">{peekText}</span>}
                </div>
              )}

              {/* V1.5 · 批次 5：其它客服正在输入 */}
              {otherTypingNames.length > 0 && (
                <div className="px-4 py-1 bg-blue-50 border-t border-blue-100 text-xs text-blue-700 shrink-0">
                  {otherTypingNames.map((name, i) => (
                    <span key={`${name}-${i}`}>
                      {i > 0 ? '，' : ''}
                      {t('{name} 正在输入…', { name })}
                    </span>
                  ))}
                </div>
              )}

              {/* Composer */}
              <div className="bg-white border-t border-slate-200 p-3 relative">
                {slashCandidates.length > 0 && (
                  <div className="absolute bottom-full left-3 right-3 mb-2 bg-white border border-slate-200 rounded-xl shadow-lg max-h-48 overflow-y-auto divide-y divide-slate-100 z-20">
                    {slashCandidates.map((c) => (
                      <button
                        key={c.id}
                        onClick={() => setDraft(c.content)}
                        className="w-full text-left px-3 py-2 hover:bg-blue-50 text-xs"
                      >
                        <div className="font-medium text-slate-800">
                          /{c.shortcut} · {c.title}
                        </div>
                        <div className="text-slate-500 truncate">{c.content}</div>
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between mb-2 text-xs">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setIsInternalNote(false)}
                      className={`px-2.5 py-1 rounded-md font-medium ${
                        !isInternalNote ? 'bg-blue-50 text-blue-700' : 'text-slate-500 hover:bg-slate-100'
                      }`}
                    >
                      {t('回复访客')}
                    </button>
                    <button
                      onClick={() => {
                        setIsInternalNote(true);
                        // 内部备注访客看不到，别再报「正在输入」
                        stopTyping();
                      }}
                      className={`px-2.5 py-1 rounded-md font-medium ${
                        isInternalNote ? 'bg-amber-100 text-amber-800' : 'text-slate-500 hover:bg-slate-100'
                      }`}
                    >
                      {t('内部备注')}
                    </button>
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/*,.pdf"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void uploadFile(f);
                        e.target.value = '';
                      }}
                    />
                    <button
                      onClick={() => fileRef.current?.click()}
                      disabled={uploading}
                      className="px-2 py-1 rounded-md text-slate-500 hover:bg-slate-100"
                    >
                      {uploading ? t('上传中…') : t('📎 图片/文件')}
                    </button>
                    {/* V1.5 · 批次 5：表情面板（点按钮不抢焦点、不触发表单提交） */}
                    <div className="relative">
                      <button
                        type="button"
                        aria-label={t('表情')}
                        aria-expanded={emojiOpen}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => setEmojiOpen((v) => !v)}
                        className="px-2 py-1 rounded-md text-slate-500 hover:bg-slate-100"
                      >
                        {t('😊 表情')}
                      </button>
                      {emojiOpen && (
                        <div className="absolute bottom-full left-0 mb-2 z-30" onMouseDown={(e) => e.preventDefault()}>
                          <EmojiPicker onPick={insertEmoji} />
                        </div>
                      )}
                    </div>
                    {!isInternalNote && activeConv && (
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => {
                            setEmojiOpen(false);
                            setProductPickerOpen((v) => !v);
                          }}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md transition-colors ${
                            productPickerOpen
                              ? 'bg-blue-50 text-blue-700'
                              : 'text-slate-500 hover:bg-slate-100 hover:text-slate-700'
                          }`}
                          data-testid="desk-open-product-picker"
                        >
                          <IconShoppingBag size={13} />
                          <span>{t('商品卡片')}</span>
                        </button>
                        {productPickerOpen && (
                          <div className="absolute bottom-full left-0 mb-2 z-30">
                            <DeskProductPicker
                              siteId={activeConv.siteId}
                              onClose={() => setProductPickerOpen(false)}
                              onSendProductCard={async (card, intro) => {
                                await sendMessage(intro || '', [
                                  {
                                    url: card.productUrl || '',
                                    name: card.title,
                                    mime: 'application/vnd.waachat.product-card',
                                    size: 0,
                                    productCard: card,
                                  },
                                ]);
                              }}
                              onSendQuickReplies={async (intro, options) => {
                                await sendMessage(intro, [
                                  {
                                    url: '',
                                    name: 'quick-replies',
                                    mime: 'application/vnd.waachat.quick-replies',
                                    size: 0,
                                    quickReplies: options,
                                  },
                                ]);
                              }}
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <span className="text-[11px] text-slate-400">
                    {t('输入 / 呼出快捷话术 · @ 邀请同事 · Ctrl+V 粘贴截图')}
                  </span>
                </div>

                <div className="flex gap-2 items-end">
                  <textarea
                    ref={textareaRef}
                    rows={3}
                    className={`flex-1 resize-none rounded-xl border px-3 py-2 text-sm focus:outline-none focus:ring-2 ${
                      isInternalNote
                        ? 'bg-amber-50/60 border-amber-300 focus:ring-amber-400'
                        : 'border-slate-200 focus:ring-blue-500'
                    }`}
                    placeholder={
                      isInternalNote ? t('写一条仅客服可见的内部备注…') : t('输入回复内容，Enter 发送…')
                    }
                    value={draft}
                    onChange={(e) => {
                      const v = e.target.value;
                      setDraft(v);
                      notifyTyping(v);
                      // V1.5 · 批次 5：行首或空白后的 `@` 唤起「邀请同事」面板
                      const caret = e.target.selectionStart ?? v.length;
                      const mm = /(?:^|\s)@([^\s@]*)$/.exec(v.slice(0, caret));
                      if (mm) {
                        setMention({ start: caret - mm[1].length - 1, query: mm[1] });
                        setInviteOpen(true);
                      } else if (mention) {
                        setMention(null);
                        setInviteOpen(false);
                      }
                    }}
                    onPaste={(e) => {
                      const item = Array.from(e.clipboardData.items).find((i) => i.type.startsWith('image/'));
                      const f = item?.getAsFile();
                      if (f) {
                        e.preventDefault();
                        void uploadFile(f);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setEmojiOpen(false);
                        setInviteOpen(false);
                        setMention(null);
                        return;
                      }
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void sendMessage(draft);
                      }
                    }}
                  />
                  <button
                    disabled={sending || !draft.trim()}
                    onClick={() => void sendMessage(draft)}
                    className={`px-4 py-2.5 rounded-xl text-white text-sm font-medium disabled:opacity-50 ${
                      isInternalNote ? 'bg-amber-600 hover:bg-amber-700' : 'bg-blue-600 hover:bg-blue-700'
                    }`}
                  >
                    {isInternalNote ? t('保存备注') : t('发送')}
                  </button>
                </div>
              </div>
            </>
          )}
        </main>

        {/* Right: Context & Quick Replies */}
        {activeConv && (
          <aside className="w-76 bg-white border-l border-slate-200 overflow-y-auto p-4 space-y-5 shrink-0">
            <div>
              <h3 className="text-xs font-semibold text-slate-400 uppercase mb-2">{t('访客信息')}</h3>
              <div className="space-y-1.5 text-xs bg-slate-50 rounded-xl p-3 border border-slate-100">
                <div>
                  <span className="text-slate-400">{t('姓名：')}</span>
                  <span className="font-medium text-slate-800">{visitorInfo?.name || activeConv.visitorName}</span>
                </div>
                {visitorInfo?.phone && (
                  <div>
                    <span className="text-slate-400">{t('手机：')}</span>
                    <span>{visitorInfo.phone}</span>
                  </div>
                )}
                {visitorInfo?.email && (
                  <div>
                    <span className="text-slate-400">{t('邮箱：')}</span>
                    <span>{visitorInfo.email}</span>
                  </div>
                )}
                {visitorInfo?.externalUserId && (
                  <div>
                    <span className="text-slate-400">{t('业务 UID：')}</span>
                    <span className="font-mono">{visitorInfo.externalUserId}</span>
                  </div>
                )}
                {visitorInfo?.lastPageUrl && (
                  <div className="truncate">
                    <span className="text-slate-400">{t('来源页：')}</span>
                    <a
                      href={visitorInfo.lastPageUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-blue-600 hover:underline"
                    >
                      {visitorInfo.lastPageUrl}
                    </a>
                  </div>
                )}
                {activeConv.csatScore && (
                  <div>
                    <span className="text-slate-400">{t('满意度：')}</span>
                    <span className="text-amber-500">{'★'.repeat(activeConv.csatScore)}</span>
                    {activeConv.csatComment && <span className="text-slate-500 ml-1">{activeConv.csatComment}</span>}
                  </div>
                )}
              </div>
            </div>

            {/* Tags */}
            <div>
              <h3 className="text-xs font-semibold text-slate-400 uppercase mb-2">{t('会话标签')}</h3>
              <div className="flex flex-wrap gap-1.5">
                {allTags.map((t) => {
                  const attached = activeConv.tags.some((x) => x.id === t.id);
                  return (
                    <button
                      key={t.id}
                      onClick={() => void toggleTag(t.id, attached)}
                      className={`text-xs px-2 py-0.5 rounded-full border transition ${
                        attached ? 'text-white border-transparent' : 'bg-white text-slate-600 border-slate-200'
                      }`}
                      style={attached ? { backgroundColor: t.color } : undefined}
                    >
                      {attached ? '✓ ' : '+ '}
                      {t.name}
                    </button>
                  );
                })}
                {allTags.length === 0 && <span className="text-xs text-slate-400">{t('可在后台添加标签')}</span>}
              </div>
            </div>

            {/* Business Context Webhook Sections */}
            {contextSections.map((sec, idx) => (
              <div key={idx}>
                <h3 className="text-xs font-semibold text-slate-400 uppercase mb-2 flex items-center gap-1.5">
                  {sec.image && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={withBase(sec.image)}
                      alt=""
                      className="w-4 h-4 rounded object-cover shrink-0"
                    />
                  )}
                  <span className="truncate">{sec.title}</span>
                </h3>
                <div className="space-y-1.5 bg-slate-50 rounded-xl p-3 border border-slate-100 text-xs">
                  {sec.items.map((it, i) => {
                    const badgeCls =
                      it.badge === 'ok'
                        ? 'bg-emerald-100 text-emerald-700'
                        : it.badge === 'warn'
                          ? 'bg-amber-100 text-amber-700'
                          : it.badge === 'error'
                            ? 'bg-rose-100 text-rose-700'
                            : it.badge === 'info'
                              ? 'bg-sky-100 text-sky-700'
                              : '';
                    const labelNode = (
                      <span className="flex items-center gap-1.5 min-w-0">
                        {it.image && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={withBase(it.image)}
                            alt=""
                            className={`w-6 h-6 shrink-0 object-cover ${
                              it.imageShape === 'circle'
                                ? 'rounded-full'
                                : it.imageShape === 'square'
                                  ? ''
                                  : 'rounded-md'
                            }`}
                          />
                        )}
                        <span className="text-slate-500 truncate">{it.label}</span>
                      </span>
                    );
                    return (
                      <div key={i} className="flex items-center justify-between gap-2">
                        {it.href ? (
                          <a
                            href={withBase(it.href)}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="min-w-0 hover:text-blue-600 transition-colors"
                          >
                            {labelNode}
                          </a>
                        ) : (
                          labelNode
                        )}
                        <span className="font-medium text-slate-800 text-right flex items-center gap-1.5 shrink-0">
                          {it.value}
                          {it.badge && badgeCls && (
                            <span className={`px-1.5 py-0.2 rounded text-[10px] ${badgeCls}`}>{it.badge}</span>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}

            {/* Quick Replies */}
            <div>
              <h3 className="text-xs font-semibold text-slate-400 uppercase mb-2">{t('快捷话术')}</h3>
              <div className="space-y-1.5">
                {canned.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => setDraft((prev) => (prev ? `${prev}\n${c.content}` : c.content))}
                    className="w-full text-left p-2 rounded-lg border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 text-xs"
                  >
                    <div className="font-medium text-slate-800">
                      /{c.shortcut} · {c.title}
                    </div>
                    <div className="text-slate-500 line-clamp-2 mt-0.5">{c.content}</div>
                  </button>
                ))}
                {canned.length === 0 && <span className="text-xs text-slate-400">{t('可在后台配置快捷话术')}</span>}
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* V1.5 · 批次 6：历史搜索面板 / 访客档案抽屉 / 导出与邮件弹窗 */}
      {searchOpen && (
        <HistorySearchPanel sites={sites} onClose={closeSearch} onOpenConversation={openConversation} />
      )}
      {profileOpen && activeConv && (
        <VisitorProfileDrawer
          visitorId={activeConv.visitorId}
          onClose={closeProfile}
          onOpenConversation={openConversation}
        />
      )}
      {exportOpen && activeConv && (
        <ExportDialog conversationId={activeConv.id} ticketNo={activeConv.ticketNo} onClose={closeExport} />
      )}
      {/* V1.5 · 批次 7：工单面板 */}
      {ticketsOpen && (
        <TicketsPanel
          sites={sites}
          agents={agents}
          onClose={closeTickets}
          onOpenConversation={openConversation}
          initialTicketId={ticketsFocusId}
        />
      )}
    </div>
  );
}

export default function DeskPage() {
  const { t } = useI18n();
  return (
    <Suspense
      fallback={
        <div className="h-screen flex items-center justify-center text-sm text-slate-400">{t('加载工作台…')}</div>
      }
    >
      <DeskInner />
    </Suspense>
  );
}
