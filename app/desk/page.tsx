'use client';

import Link from 'next/link';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { withBase } from '@/lib/base-path';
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
  status: 'queued' | 'active' | 'resolved' | 'offline';
  assignedAgentId: number | null;
  assignedAgentName: string | null;
  unreadAgentCount: number;
  lastMessagePreview: string;
  lastMessageAt: string;
  csatScore: number | null;
  csatComment: string;
  tags: Tag[];
}

interface Attachment {
  url: string;
  name: string;
  mime: string;
  size: number;
}

interface Message {
  id: number;
  senderType: 'visitor' | 'agent' | 'system';
  senderName: string;
  isInternalNote: boolean;
  msgType: string;
  content: string;
  attachments: Attachment[];
  source: string;
  createdAt: string;
}

interface ContextSection {
  title: string;
  items: Array<{ label: string; value: string; badge?: string }>;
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

function formatDuration(sec: number): string {
  if (!sec || sec < 0) return '刚刚';
  if (sec < 60) return `${sec} 秒`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m} 分钟`;
  const h = Math.floor(m / 60);
  return `${h} 小时 ${m % 60} 分`;
}

function DeskInner() {
  const router = useRouter();
  const sp = useSearchParams();
  const initialConvId = Number(sp.get('c') || 0) || null;

  const [me, setMe] = useState<{ id: number; displayName: string; role: string; status: string } | null>(null);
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

  const msgEndRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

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
      document.title = totalUnread > 0 ? `(${totalUnread}) WaaChat 工作台` : 'WaaChat 工作台';
    }
  }, [siteFilter, statusFilter, assignedFilter, search, router]);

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
          payload?: { message?: Message };
        };
        void loadList();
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
  }, [selectedId, loadList, loadDetail, loadVisitors]);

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
      showNotice(json.error || '接单失败');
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

  // Sneak peek：当前会话里访客正在输入的内容（8 秒内有效）
  const activeTyping = selectedId ? typingByConv[selectedId] : undefined;
  const peekText = activeTyping && nowTs - activeTyping.at < 8000 ? activeTyping.text : '';

  return (
    <div className="h-screen flex flex-col bg-slate-100 overflow-hidden">
      {/* Top Bar */}
      <header className="h-13 bg-slate-900 text-white px-4 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 font-bold text-sm">
            <span className="w-7 h-7 rounded-lg bg-blue-500 flex items-center justify-center">W</span>
            <span>WaaChat 工作台</span>
          </div>
          <span
            className={`text-[11px] px-2 py-0.5 rounded-full ${
              sseConnected ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
            }`}
          >
            {sseConnected ? '● 实时已连接' : '○ 重连中…'}
          </span>
        </div>
        <div className="flex items-center gap-3 text-xs">
          {notice && (
            <span className="px-2.5 py-1 rounded-md bg-amber-500/20 text-amber-200 border border-amber-400/30">
              {notice}
            </span>
          )}
          {me && myLoad && (
            <span
              className={`px-2 py-1 rounded-md border ${
                myLoad.openCount >= myLoad.maxConcurrentChats
                  ? 'bg-rose-500/20 text-rose-200 border-rose-400/30'
                  : 'bg-slate-800 text-slate-300 border-slate-700'
              }`}
              title="当前接待中的会话数 / 接待上限"
            >
              接待中 {myLoad.openCount}/{myLoad.maxConcurrentChats}
            </span>
          )}
          {me && (
            <select
              value={me.status}
              onChange={(e) => void updateMyStatus(e.target.value)}
              className="bg-slate-800 border border-slate-700 rounded-md px-2 py-1 text-xs text-white"
            >
              <option value="online">🟢 在线</option>
              <option value="away">🟡 暂离</option>
              <option value="offline">⚫ 离线</option>
            </select>
          )}
          <span className="text-slate-300">{me?.displayName}</span>
          {(me?.role === 'owner' || me?.role === 'admin') && (
            <Link
              href="/admin"
              className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700"
            >
              独立后台配置
            </Link>
          )}
          <button
            onClick={async () => {
              await fetch('/api/auth/logout', { method: 'POST' });
              router.push('/login');
            }}
            className="text-slate-400 hover:text-white"
          >
            退出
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
              会话 ({conversations.length})
            </button>
            <button
              onClick={() => setLeftTab('visitors')}
              className={`flex-1 py-2.5 font-medium border-b-2 transition ${
                leftTab === 'visitors'
                  ? 'border-blue-600 text-blue-600 bg-blue-50/40'
                  : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              在线访客 ({visitors.length})
            </button>
          </div>

          {leftTab === 'chats' && (
            <>
          <div className="p-3 border-b border-slate-200 space-y-2">
            <div className="flex gap-2">
              <select
                value={siteFilter}
                onChange={(e) => setSiteFilter(e.target.value)}
                className="flex-1 text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-slate-50"
              >
                <option value="">全部站点 ({sites.length})</option>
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
                <option value="open">进行中</option>
                <option value="resolved">已解决</option>
                <option value="all">全部</option>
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
                  {label}
                </button>
              ))}
            </div>
            <input
              className="w-full text-xs border border-slate-200 rounded-lg px-2.5 py-1.5"
              placeholder="搜索单号 / 访客 / 消息…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {conversations.length === 0 && (
              <div className="p-8 text-center text-xs text-slate-400">暂无符合条件的会话</div>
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
                    {c.lastMessagePreview || '(尚无消息)'}
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>
                      #{c.ticketNo} · {c.assignedAgentName || '未认领'}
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
                  当前没有在线访客
                  <div className="mt-1 text-[11px]">访客打开网站后约 20 秒内会出现在这里</div>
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
                          {v.name || '匿名访客'}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400 shrink-0">{formatDuration(v.onlineSeconds)}</span>
                    </div>

                    <div className="text-xs text-slate-500 truncate">
                      {v.device === 'mobile' ? '📱' : v.device === 'tablet' ? '📲' : '💻'}{' '}
                      {v.browser || '未知浏览器'} · {v.os || '未知系统'}
                      {v.tabs > 1 ? ` · ${v.tabs} 个标签页` : ''}
                      {v.externalUserId ? ` · UID ${v.externalUserId}` : ''}
                    </div>

                    {v.pageUrl && (
                      <div className="text-xs text-slate-600 truncate mt-0.5" title={v.pageUrl}>
                        正在看：
                        <a href={v.pageUrl} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">
                          {v.pageTitle || v.pageUrl}
                        </a>
                      </div>
                    )}
                    {v.referrer && (
                      <div className="text-[11px] text-slate-400 truncate" title={v.referrer}>
                        来源：{v.referrer}
                      </div>
                    )}

                    {peek && (
                      <div className="mt-1.5 px-2 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                        <span className="font-semibold">正在输入：</span>
                        <span className="break-words">{peek}</span>
                      </div>
                    )}

                    {v.openConversationId && (
                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                        <span>
                          会话 #{v.openTicketNo}（
                          {v.openStatus === 'active' ? '接待中' : v.openStatus === 'queued' ? '排队中' : '留言中'}）
                        </span>
                        <button
                          onClick={() => {
                            setSelectedId(v.openConversationId);
                            setLeftTab('chats');
                          }}
                          className="text-blue-600 hover:underline"
                        >
                          打开会话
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
                        {v.openConversationId ? '主动发消息' : '主动发起会话'}
                      </button>
                      <button
                        onClick={() => setExpandedVisitor(expanded ? null : v.visitorId)}
                        className="px-2 py-1 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-100"
                      >
                        {expanded ? '收起轨迹' : '浏览轨迹'}
                      </button>
                    </div>

                    {inviteFor === v.visitorId && (
                      <div className="mt-2 space-y-1.5">
                        <textarea
                          rows={2}
                          value={inviteText}
                          onChange={(e) => setInviteText(e.target.value)}
                          placeholder="打个招呼，例如：您好，需要帮忙吗？"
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
                            取消
                          </button>
                          <button
                            disabled={inviting || !inviteText.trim()}
                            onClick={() => void inviteVisitor(v.visitorId)}
                            className="px-3 py-1 text-xs rounded-md bg-blue-600 text-white disabled:opacity-50"
                          >
                            {inviting ? '发送中…' : '发送'}
                          </button>
                        </div>
                      </div>
                    )}

                    {expanded && (
                      <ol className="mt-2 space-y-1 border-l-2 border-slate-200 pl-2">
                        {v.recentPages.length === 0 && <li className="text-[11px] text-slate-400">暂无轨迹</li>}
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
              <div>从左侧选择一个会话开始实时接待</div>
            </div>
          ) : (
            <>
              <div className="h-14 bg-white border-b border-slate-200 px-4 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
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
                      ? '已解决'
                      : activeConv.assignedAgentName
                        ? `接待中: ${activeConv.assignedAgentName}`
                        : '待接单'}
                  </span>
                  {activeSite && activeConv.status !== 'resolved' && (
                    <span
                      className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-500"
                      title={
                        activeSite.autoTransferSec > 0
                          ? `接单后 ${activeSite.autoTransferSec} 秒无首响会自动转给其他在线客服`
                          : '未开启超时自动转接'
                      }
                    >
                      {ROUTING_MODE_LABEL[activeSite.routingMode] || '手动接单'}
                      {activeSite.autoTransferSec > 0 ? ` · ${activeSite.autoTransferSec}s 转接` : ''}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 text-xs">
                  {activeConv.assignedAgentId !== me?.id && (
                    <button
                      onClick={() => void claimOrTransfer()}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700"
                    >
                      接单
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
                    <option value="">转接客服…</option>
                    {agents.map((a) => {
                      const full = a.openCount >= a.maxConcurrentChats;
                      return (
                        <option key={a.id} value={a.id} disabled={full}>
                          {a.displayName}（{AGENT_STATUS_LABEL[a.status] || a.status} · {a.openCount}/{a.maxConcurrentChats}
                          {full ? ' 已满' : ''}）
                        </option>
                      );
                    })}
                  </select>
                  {activeConv.status !== 'resolved' ? (
                    <button
                      onClick={() => void changeStatus('resolved')}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700"
                    >
                      标记已解决
                    </button>
                  ) : (
                    <button
                      onClick={() => void changeStatus('active')}
                      className="px-3 py-1.5 rounded-lg border border-blue-200 text-blue-600 hover:bg-blue-50"
                    >
                      重新打开
                    </button>
                  )}
                </div>
              </div>

              {/* Messages */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {messages.map((m) => {
                  const isAgent = m.senderType === 'agent';
                  return (
                    <div key={m.id} className={`flex flex-col ${isAgent ? 'items-end' : 'items-start'}`}>
                      <div className="text-[11px] text-slate-400 mb-1 flex items-center gap-1.5">
                        <span>{m.senderName}</span>
                        <span className="px-1.5 py-0.2 rounded bg-slate-200/70 text-slate-600 text-[10px]">
                          {SOURCE_LABEL[m.source] || m.source}
                        </span>
                        {m.isInternalNote && (
                          <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[10px]">
                            内部备注（访客不可见）
                          </span>
                        )}
                        <span>{m.createdAt.slice(5, 16)}</span>
                      </div>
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
                            {att.mime.startsWith('image/') ? (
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
                    </div>
                  );
                })}
                <div ref={msgEndRef} />
              </div>

              {/* Sneak peek：访客正在输入 */}
              {peekText && (
                <div className="px-4 py-1.5 bg-amber-50 border-t border-amber-200 text-xs text-amber-900 flex items-center gap-2 shrink-0">
                  <span className="font-semibold shrink-0">访客正在输入</span>
                  <span className="truncate">{peekText}</span>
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
                      回复访客
                    </button>
                    <button
                      onClick={() => setIsInternalNote(true)}
                      className={`px-2.5 py-1 rounded-md font-medium ${
                        isInternalNote ? 'bg-amber-100 text-amber-800' : 'text-slate-500 hover:bg-slate-100'
                      }`}
                    >
                      内部备注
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
                      {uploading ? '上传中…' : '📎 图片/文件'}
                    </button>
                  </div>
                  <span className="text-[11px] text-slate-400">输入 / 呼出快捷话术 · Ctrl+V 粘贴截图</span>
                </div>

                <div className="flex gap-2 items-end">
                  <textarea
                    rows={3}
                    className={`flex-1 resize-none rounded-xl border px-3 py-2 text-sm focus:outline-none focus:ring-2 ${
                      isInternalNote
                        ? 'bg-amber-50/60 border-amber-300 focus:ring-amber-400'
                        : 'border-slate-200 focus:ring-blue-500'
                    }`}
                    placeholder={isInternalNote ? '写一条仅客服可见的内部备注…' : '输入回复内容，Enter 发送…'}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onPaste={(e) => {
                      const item = Array.from(e.clipboardData.items).find((i) => i.type.startsWith('image/'));
                      const f = item?.getAsFile();
                      if (f) {
                        e.preventDefault();
                        void uploadFile(f);
                      }
                    }}
                    onKeyDown={(e) => {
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
                    {isInternalNote ? '保存备注' : '发送'}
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
              <h3 className="text-xs font-semibold text-slate-400 uppercase mb-2">访客信息</h3>
              <div className="space-y-1.5 text-xs bg-slate-50 rounded-xl p-3 border border-slate-100">
                <div>
                  <span className="text-slate-400">姓名：</span>
                  <span className="font-medium text-slate-800">{visitorInfo?.name || activeConv.visitorName}</span>
                </div>
                {visitorInfo?.phone && (
                  <div>
                    <span className="text-slate-400">手机：</span>
                    <span>{visitorInfo.phone}</span>
                  </div>
                )}
                {visitorInfo?.email && (
                  <div>
                    <span className="text-slate-400">邮箱：</span>
                    <span>{visitorInfo.email}</span>
                  </div>
                )}
                {visitorInfo?.externalUserId && (
                  <div>
                    <span className="text-slate-400">业务 UID：</span>
                    <span className="font-mono">{visitorInfo.externalUserId}</span>
                  </div>
                )}
                {visitorInfo?.lastPageUrl && (
                  <div className="truncate">
                    <span className="text-slate-400">来源页：</span>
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
                    <span className="text-slate-400">满意度：</span>
                    <span className="text-amber-500">{'★'.repeat(activeConv.csatScore)}</span>
                    {activeConv.csatComment && <span className="text-slate-500 ml-1">{activeConv.csatComment}</span>}
                  </div>
                )}
              </div>
            </div>

            {/* Tags */}
            <div>
              <h3 className="text-xs font-semibold text-slate-400 uppercase mb-2">会话标签</h3>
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
                {allTags.length === 0 && <span className="text-xs text-slate-400">可在后台添加标签</span>}
              </div>
            </div>

            {/* Business Context Webhook Sections */}
            {contextSections.map((sec, idx) => (
              <div key={idx}>
                <h3 className="text-xs font-semibold text-slate-400 uppercase mb-2">{sec.title}</h3>
                <div className="space-y-1.5 bg-slate-50 rounded-xl p-3 border border-slate-100 text-xs">
                  {sec.items.map((it, i) => (
                    <div key={i} className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 truncate">{it.label}</span>
                      <span className="font-medium text-slate-800 text-right">{it.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}

            {/* Quick Replies */}
            <div>
              <h3 className="text-xs font-semibold text-slate-400 uppercase mb-2">快捷话术</h3>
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
                {canned.length === 0 && <span className="text-xs text-slate-400">可在后台配置快捷话术</span>}
              </div>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

export default function DeskPage() {
  return (
    <Suspense fallback={<div className="h-screen flex items-center justify-center text-sm text-slate-400">加载工作台…</div>}>
      <DeskInner />
    </Suspense>
  );
}
