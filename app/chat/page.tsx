'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { withBase } from '@/lib/base-path';
import { resolveAvatarSize, resolveBotAvatarUrl } from '@/lib/avatars';
import { useI18n } from '@/components/i18n-provider';
import { EmojiPicker } from '@/components/emoji-picker';
import { BrandLogo } from '@/components/brand-logo';
import { AgentAvatar } from '@/components/agent-avatar';
import { IconChevronRight, IconClose, IconHelpCircle, IconPaperclip, IconSend, IconSmile } from '@/components/icons';
import { ProductCardView, QuickRepliesView, type RichProductCard } from '@/components/rich-message-card';
import {
  PRODUCT_CARD_AUTO_MAX_WIDTH,
  type ProductCardSize,
  type ProductImageRatio,
} from '@/lib/product-card';

interface Attachment {
  url: string;
  name: string;
  mime: string;
  size: number;
  productCard?: RichProductCard;
  quickReplies?: string[];
  /** 批次 F：机器人兜底回复里的「转人工客服」动作 */
  handoff?: boolean;
}

interface ChatMessage {
  id: number;
  senderType: 'visitor' | 'agent' | 'system' | 'bot';
  /** V1.5 · 批次 5：用于判断「这条是不是我发的」（撤回权限） */
  senderId?: string;
  senderName: string;
  msgType: string;
  content: string;
  attachments: Attachment[];
  source?: string;
  createdAt: string;
  /** V1.5 · 批次 5：编辑 / 撤回标记（撤回后 content 与 attachments 由服务端清空） */
  editedAt?: string | null;
  recalledAt?: string | null;
  /** V1.6：客服头像 */
  senderAvatarUrl?: string | null;
  /** V1.6：该客服是否开启「显示头像」 */
  senderShowAvatar?: boolean;
}

interface QueueInfo {
  status: string;
  queued: boolean;
  /** 1 = 下一个被接待；不在队列里为 0 */
  position: number;
  waitingCount: number;
  assignedAgentName: string | null;
}

interface SessionData {
  site: {
    id: number;
    siteKey: string;
    name: string;
    widgetConfig: {
      primaryColor: string;
      title: string;
      subtitle: string;
      welcomeMessage: string;
      /** V1.5 · 批次 7：非营业时间横幅文案 */
      offlineMessage?: string;
      /** 批次 F：知识库问答机器人 */
      botEnabled?: boolean;
      botName?: string;
      botFallback?: string;
      botAvatarUrl?: string;
      botAvatarSize?: number;
      agentAvatarSize?: number;
      headerStyle?: 'gradient' | 'solid';
      showAgentAvatars?: boolean;
      brandPoweredBy?: boolean;
      requirePreChatForm?: boolean;
      preChatTitle?: string;
      preChatFields?: Array<{
        key: string;
        label: string;
        type: 'text' | 'email' | 'tel' | 'select';
        required: boolean;
        placeholder?: string;
        options?: string[];
      }>;
      quickQuestions?: string[];
      faqs?: Array<{ id: string; question: string; answer: string }>;
      productCardSize?: ProductCardSize;
      productCardWidth?: number;
      productCardImageRatio?: ProductImageRatio;
    };
    /** V1.5 · 批次 7：营业时间原始配置 + 服务端算好的当前状态 */
    businessHours?: unknown;
    business?: {
      open: boolean;
      offline: boolean;
      summary: string;
      nextOpenAt?: string | null;
    };
    agents?: Array<{
      id: number;
      displayName: string;
      avatarUrl?: string;
      showAvatar?: boolean;
      status: string;
    }>;
    onlineCount?: number;
  };
  visitor: {
    id: number;
    visitorToken: string;
    name: string;
    email?: string;
    phone?: string;
    externalUserId?: string | null;
    preChatCompleted?: boolean;
  };
  conversation: {
    id: number;
    ticketNo: string;
    status: string;
    csatScore: number | null;
  };
  messages: ChatMessage[];
  /** V1.5 · 批次 3：排队信息（手动接单 / 暂无可用客服时才会 queued） */
  queue?: QueueInfo | null;
}

/** V1.5 · 批次 5：满意度弹窗的五档表情 */
const CSAT_FACES: { score: number; emoji: string; label: string }[] = [
  { score: 1, emoji: '😠', label: '非常不满意' },
  { score: 2, emoji: '😕', label: '不太满意' },
  { score: 3, emoji: '😐', label: '一般' },
  { score: 4, emoji: '🙂', label: '满意' },
  { score: 5, emoji: '😍', label: '非常满意' },
];

function ChatInner() {
  const { t, tApi, locale } = useI18n();
  const sp = useSearchParams();
  const siteKey = sp.get('site') || '';
  const token = sp.get('token') || '';
  const isEmbed = sp.get('embed') === '1';
  const pageUrl = sp.get('pageUrl') || '';

  const [session, setSession] = useState<SessionData | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [handoffLoading, setHandoffLoading] = useState(false);
  const [resumingBot, setResumingBot] = useState(false);
  const [csatScore, setCsatScore] = useState(5);
  const [csatComment, setCsatComment] = useState('');
  const [csatDone, setCsatDone] = useState(false);
  /** V1.5 · 批次 5：满意度弹窗（替代原来塞在消息流里的内联卡片） */
  const [csatOpen, setCsatOpen] = useState(false);
  const [csatSkipped, setCsatSkipped] = useState(false);
  const [csatSubmitting, setCsatSubmitting] = useState(false);
  /** V1.5 · 批次 5：客服「正在输入」——按客服 id 记时间戳，过期自动清 */
  const [agentTyping, setAgentTyping] = useState<Record<number, { name: string; at: number }>>({});
  const [showEmoji, setShowEmoji] = useState(false);
  /** 自动问候语（由宿主页面 widget.js 的触发器 postMessage 过来，不落库、不算真实消息） */
  const [greeting, setGreeting] = useState<{ agentName: string; message: string } | null>(null);
  const [queue, setQueue] = useState<QueueInfo | null>(null);
  /** V1.5 · 批次 7：离线留言表单 + 已生成的工单号 */
  const [offlineOpen, setOfflineOpen] = useState(false);
  const [offlineSubmitting, setOfflineSubmitting] = useState(false);
  const [offlineForm, setOfflineForm] = useState({ name: '', email: '', phone: '', content: '' });
  const [offlineTicketNo, setOfflineTicketNo] = useState<string | null>(null);
  /** 批次 B：聊前表单 & 自助 FAQ */
  const [preChatCompleted, setPreChatCompleted] = useState(false);
  const [preChatValues, setPreChatValues] = useState<Record<string, string>>({});
  const [preChatSubmitting, setPreChatSubmitting] = useState(false);
  const [faqOpen, setFaqOpen] = useState(false);
  const [expandedFaqId, setExpandedFaqId] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 撤回请求进行中的消息 id（防止重复点击） */
  const recallingRef = useRef<number | null>(null);

  /** 接收宿主页面转发的自动问候语；挂载后通知宿主「我已就绪」（应对 iframe 早已加载完的情况） */
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const d = e.data as { source?: string; type?: string; agentName?: string; message?: string } | null;
      if (!d || d.source !== 'waachat-host' || d.type !== 'greeting' || !d.message) return;
      setGreeting((prev) => prev ?? { agentName: d.agentName || t('客服'), message: String(d.message) });
    };
    window.addEventListener('message', onMessage);
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ source: 'waachat', type: 'ready' }, '*');
      }
    } catch {
      /* 跨域父窗口不可达时忽略 */
    }
    return () => window.removeEventListener('message', onMessage);
  }, [t]);

  /** Sneak peek：把「正在输入的内容」实时推给客服工作台 */
  const reportTyping = useCallback(
    (value: string) => {
      if (!session) return;
      const convId = session.conversation.id;
      const vt = session.visitor.visitorToken;
      if (typingTimer.current) clearTimeout(typingTimer.current);
      typingTimer.current = setTimeout(
        () => {
          void fetch('/api/chat/typing', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Visitor-Token': vt },
            body: JSON.stringify({ conversationId: convId, visitorToken: vt, text: value.slice(0, 500) }),
          }).catch(() => {});
        },
        value ? 700 : 0,
      );
    },
    [session?.conversation.id, session?.visitor.visitorToken],
  );

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
    });
  }, []);

  const initSession = useCallback(
    async (forceNew = false) => {
      if (!siteKey) {
        setError(t('缺少 site 参数（例如 /chat?site=demo）'));
        return;
      }
      setError('');
      const storageKey = `waachat_vt_${siteKey}`;
      const savedToken = typeof window !== 'undefined' ? window.localStorage.getItem(storageKey) || '' : '';
      try {
        const res = await fetch('/api/chat/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            siteKey,
            token: token || undefined,
            visitorToken: savedToken || undefined,
            pageUrl,
            forceNew,
          }),
        });
        const json = (await res.json()) as { ok: boolean; data?: SessionData; error?: string };
        if (!json.ok || !json.data) throw new Error(json.error ? tApi(json.error) : t('连接客服失败'));
        window.localStorage.setItem(storageKey, json.data.visitor.visitorToken);
        setSession(json.data);
        setMessages(json.data.messages || []);
        setQueue(json.data.queue ?? null);
        setPreChatCompleted(
          Boolean(json.data.visitor.preChatCompleted || json.data.visitor.externalUserId),
        );
        setPreChatValues({
          name: json.data.visitor.name && json.data.visitor.name !== '访客' ? json.data.visitor.name : '',
          email: json.data.visitor.email || '',
          phone: json.data.visitor.phone || '',
        });
        setCsatDone(Boolean(json.data.conversation.csatScore));
        // 新会话要重新给一次评价机会
        setCsatSkipped(false);
        setCsatOpen(false);
        setCsatScore(5);
        setCsatComment('');
        setAgentTyping({});
        scrollToBottom();
      } catch (e) {
        setError(e instanceof Error ? e.message : t('连接客服失败'));
      }
    },
    [siteKey, token, pageUrl, scrollToBottom, t, tApi],
  );

  useEffect(() => {
    void initSession(false);
  }, [initSession]);

  useEffect(() => {
    if (!session) return;
    const convId = session.conversation.id;
    const vt = session.visitor.visitorToken;
    const es = new EventSource(`/api/stream/chat/${convId}?visitorToken=${encodeURIComponent(vt)}`);

    const refresh = async () => {
      try {
        const res = await fetch(`/api/chat/conversations/${convId}/messages`, {
          headers: { 'X-Visitor-Token': vt },
        });
        const json = (await res.json()) as {
          ok: boolean;
          data?: { conversation: SessionData['conversation']; messages: ChatMessage[]; queue?: QueueInfo | null };
        };
        if (json.ok && json.data) {
          setMessages(json.data.messages);
          setSession((prev) => (prev ? { ...prev, conversation: json.data!.conversation } : prev));
          if ('queue' in json.data) setQueue(json.data.queue ?? null);
          scrollToBottom();
        }
      } catch {
        // ignore
      }
    };

    es.addEventListener('message.created', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as { payload?: { message?: ChatMessage } };
        const m = parsed.payload?.message;
        if (m) {
          setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
          scrollToBottom();
          // 客服开口了 → 「正在输入」提示立刻收掉（否则要等 3 秒过期）
          if (m.senderType === 'agent') {
            setAgentTyping((prev) => {
              if (Object.keys(prev).length === 0) return prev;
              const next = { ...prev };
              delete next[Number(m.senderId ?? 0)];
              return next;
            });
          }
          if (m.senderType === 'agent' && isEmbed && window.parent !== window) {
            window.parent.postMessage({ source: 'waachat', type: 'unread', count: 1 }, '*');
          }
          void fetch(`/api/chat/conversations/${convId}/read`, {
            method: 'POST',
            headers: { 'X-Visitor-Token': vt },
          }).catch(() => {});
        } else {
          void refresh();
        }
      } catch {
        void refresh();
      }
    });

    /**
     * V1.5 · 批次 5：客服编辑 / 撤回消息后，服务端会把整条消息重新推一遍。
     * ⚠️ 必须**按 id 替换**，不能追加（否则会出现「撤回了一条又冒出一条新的」）。
     */
    es.addEventListener('message.updated', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as { payload?: { message?: ChatMessage } };
        const m = parsed.payload?.message;
        if (!m) {
          void refresh();
          return;
        }
        setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, ...m } : x)));
      } catch {
        void refresh();
      }
    });

    /** V1.5 · 批次 5：客服「正在输入」 */
    es.addEventListener('agent.typing', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as {
          payload?: { agentId?: number; agentName?: string; isTyping?: boolean };
        };
        const p = parsed.payload;
        if (!p?.agentId) return;
        setAgentTyping((prev) => {
          const next = { ...prev };
          if (p.isTyping === false) delete next[Number(p.agentId)];
          else next[Number(p.agentId)] = { name: p.agentName || t('客服'), at: Date.now() };
          return next;
        });
      } catch {
        // ignore
      }
    });

    es.addEventListener('conversation.updated', () => {
      void refresh();
    });

    return () => es.close();
  }, [session?.conversation.id, session?.visitor.visitorToken, isEmbed, scrollToBottom, t]);

  /** V1.5 · 批次 3：排队中每 10 秒刷新一次位次（被自动分配 / 客服接单后横幅自动消失） */
  useEffect(() => {
    if (!session || !queue?.queued) return;
    const convId = session.conversation.id;
    const vt = session.visitor.visitorToken;
    const siteKey = session.site.siteKey;
    let cancelled = false;
    const poll = async () => {
      try {
        const qs = new URLSearchParams({ siteKey, visitorToken: vt, conversationId: String(convId) });
        const res = await fetch(`/api/chat/queue?${qs.toString()}`, { headers: { 'X-Visitor-Token': vt } });
        const json = (await res.json()) as { ok: boolean; data?: QueueInfo };
        if (!cancelled && json.ok && json.data) {
          setQueue(json.data);
          if (json.data.assignedAgentName) {
            setSession((prev) =>
              prev
                ? {
                    ...prev,
                    conversation: { ...prev.conversation, status: json.data!.status },
                  }
                : prev,
            );
          }
        }
      } catch {
        // ignore
      }
    };
    const timer = setInterval(() => void poll(), 10000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [session?.conversation.id, session?.visitor.visitorToken, session?.site.siteKey, queue?.queued]);

  /** V1.5 · 批次 5：客服「正在输入」超过 3 秒没续期就自动消失（避免客服切走时一直挂着） */
  useEffect(() => {
    if (Object.keys(agentTyping).length === 0) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setAgentTyping((prev) => {
        const entries = Object.entries(prev).filter(([, v]) => now - v.at < 3000);
        if (entries.length === Object.keys(prev).length) return prev;
        return Object.fromEntries(entries);
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [agentTyping]);

  /** V1.5 · 批次 5：会话被客服结束后弹出满意度评价（只弹一次，可跳过） */
  useEffect(() => {
    if (session?.conversation.status === 'resolved' && !csatDone && !csatSkipped) setCsatOpen(true);
  }, [session?.conversation.status, csatDone, csatSkipped]);

  const sendMessage = async (content: string, attachments: Attachment[] = []) => {
    if (!session || sending) return;
    if (!content.trim() && attachments.length === 0) return;
    const draftBeforeSend = text;
    setSending(true);
    // 先清空输入框再发请求：机器人 / AI 回复可能耗时数秒，不能让已发送的文字一直留在输入框里
    setText('');
    reportTyping('');
    try {
      const res = await fetch(`/api/chat/conversations/${session.conversation.id}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Visitor-Token': session.visitor.visitorToken,
        },
        body: JSON.stringify({ content, attachments }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: {
          message: ChatMessage;
          /** 批次 F：机器人回复 */
          botMessage?: ChatMessage | null;
          /** 批次 F：机器人会话转人工 */
          handoff?: boolean;
          handoffMessage?: ChatMessage | null;
          conversation?: SessionData['conversation'];
          queue?: QueueInfo | null;
          /** V1.5 · 批次 7：离线留言被捕获成工单 */
          offline?: boolean;
          ticket?: { ticketNo: string } | null;
        };
        error?: string;
      };
      if (!json.ok) throw new Error(json.error ? tApi(json.error) : t('发送失败'));
      const d = json.data;
      if (d && 'queue' in d) setQueue(d.queue ?? null);
      if (d?.ticket?.ticketNo) setOfflineTicketNo(d.ticket.ticketNo);
      if (d?.conversation) {
        setSession((prev) => (prev ? { ...prev, conversation: d.conversation! } : prev));
      }
      if (d?.message) {
        setMessages((prev) => (prev.some((x) => x.id === d.message.id) ? prev : [...prev, d.message]));
      }
      // 机器人回复 / 转人工系统提示（SSE 也会发一遍，按 id 去重）
      for (const extra of [d?.botMessage, d?.handoffMessage]) {
        if (!extra) continue;
        setMessages((prev) => (prev.some((x) => x.id === extra.id) ? prev : [...prev, extra]));
      }
      if (d?.botMessage || d?.handoffMessage || d?.handoff) scrollToBottom();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('发送失败'));
      // 发送失败时恢复草稿；若用户已重新输入新内容则不要覆盖
      setText((prev) => (prev ? prev : draftBeforeSend));
    } finally {
      setSending(false);
    }
  };

  /** 批次 F：机器人会话 → 点「转人工客服」 */
  const handoffToHuman = async () => {
    if (!session || handoffLoading) return;
    setHandoffLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/chat/conversations/${session.conversation.id}/handoff`, {
        method: 'POST',
        headers: { 'X-Visitor-Token': session.visitor.visitorToken },
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: {
          handoff?: boolean;
          conversation?: SessionData['conversation'];
          message?: ChatMessage | null;
          queue?: QueueInfo | null;
          offline?: boolean;
          ticket?: { ticketNo: string } | null;
        };
        error?: string;
      };
      if (!json.ok) throw new Error(json.error ? tApi(json.error) : t('转接失败'));
      const d = json.data;
      if (d?.conversation) {
        setSession((prev) => (prev ? { ...prev, conversation: d.conversation! } : prev));
      }
      if (d && 'queue' in d) setQueue(d.queue ?? null);
      if (d?.ticket?.ticketNo) setOfflineTicketNo(d.ticket.ticketNo);
      if (d?.message) {
        setMessages((prev) => (prev.some((x) => x.id === d.message!.id) ? prev : [...prev, d.message!]));
        scrollToBottom();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : t('转接失败'));
    } finally {
      setHandoffLoading(false);
    }
  };

  /** 批次 F：访客手动结束人工客服，回到机器人对话 */
  const resumeBot = async () => {
    if (!session || resumingBot) return;
    setResumingBot(true);
    setError('');
    try {
      const res = await fetch(`/api/chat/conversations/${session.conversation.id}/resume-bot`, {
        method: 'POST',
        headers: { 'X-Visitor-Token': session.visitor.visitorToken },
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: {
          resumed?: boolean;
          conversation?: SessionData['conversation'];
          message?: ChatMessage | null;
          queue?: QueueInfo | null;
        };
        error?: string;
      };
      if (!json.ok) throw new Error(json.error ? tApi(json.error) : t('切换失败'));
      const d = json.data;
      if (d?.conversation) {
        setSession((prev) => (prev ? { ...prev, conversation: d.conversation! } : prev));
      }
      if (d && 'queue' in d) setQueue(d.queue ?? null);
      if (d?.message) {
        setMessages((prev) => (prev.some((x) => x.id === d.message!.id) ? prev : [...prev, d.message!]));
        scrollToBottom();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : t('切换失败'));
    } finally {
      setResumingBot(false);
    }
  };

  /**
   * V1.5 · 批次 7：提交离线留言表单（留言内容 + 联系方式）
   * 服务端会把留言落成一条访客消息、把会话转成 offline 并生成工单，
   * 同时推一条带工单号的系统回执（走 SSE，无需这里手动插消息）。
   */
  const submitOffline = async () => {
    if (!session || offlineSubmitting) return;
    const content = offlineForm.content.trim();
    if (!content) {
      setError(t('请填写留言内容'));
      return;
    }
    if (!offlineForm.email.trim() && !offlineForm.phone.trim()) {
      setError(t('请填写手机号或邮箱，方便我们联系您'));
      return;
    }
    setOfflineSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/chat/offline', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Visitor-Token': session.visitor.visitorToken,
        },
        body: JSON.stringify({
          siteKey: session.site.siteKey,
          visitorToken: session.visitor.visitorToken,
          pageUrl,
          name: offlineForm.name.trim(),
          email: offlineForm.email.trim(),
          phone: offlineForm.phone.trim(),
          content,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: { message?: ChatMessage; ticket?: { ticketNo: string } | null };
        error?: string;
      } | null;
      if (!json?.ok) throw new Error(json?.error ? tApi(json.error) : t('留言提交失败'));
      const m = json.data?.message;
      if (m) {
        setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
        scrollToBottom();
      }
      if (json.data?.ticket?.ticketNo) setOfflineTicketNo(json.data.ticket.ticketNo);
      setOfflineForm({ name: '', email: '', phone: '', content: '' });
      setOfflineOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('留言提交失败'));
    } finally {
      setOfflineSubmitting(false);
    }
  };

  const uploadFile = async (file: File) => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/uploads', { method: 'POST', body: fd });
      const json = (await res.json()) as { ok: boolean; data?: Attachment; error?: string };
      if (!json.ok || !json.data) throw new Error(json.error ? tApi(json.error) : t('上传失败'));
      await sendMessage('', [json.data]);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('上传失败'));
    } finally {
      setUploading(false);
    }
  };

  const submitCsat = async () => {
    if (!session || csatSubmitting) return;
    setCsatSubmitting(true);
    try {
      const res = await fetch(`/api/chat/conversations/${session.conversation.id}/csat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Visitor-Token': session.visitor.visitorToken,
        },
        body: JSON.stringify({ score: csatScore, comment: csatComment }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (json && json.ok === false) throw new Error(json.error ? tApi(json.error) : t('提交失败'));
      setCsatDone(true);
      // 弹窗保持打开一小会儿显示「感谢」，随后自动收起
      setTimeout(() => setCsatOpen(false), 1500);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('提交失败'));
    } finally {
      setCsatSubmitting(false);
    }
  };

  /** V1.5 · 批次 5：访客撤回自己刚发的消息（服务端限 2 分钟、仅 web 来源） */
  const recallMessage = async (msgId: number) => {
    if (!session || recallingRef.current === msgId) return;
    recallingRef.current = msgId;
    try {
      const res = await fetch(`/api/chat/conversations/${session.conversation.id}/messages/${msgId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Visitor-Token': session.visitor.visitorToken,
        },
        body: JSON.stringify({ action: 'recall' }),
      });
      const json = (await res.json()) as { ok: boolean; data?: { message: ChatMessage }; error?: string };
      if (!json.ok) throw new Error(json.error ? tApi(json.error) : t('撤回失败'));
      if (json.data?.message) {
        const m = json.data.message;
        setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, ...m } : x)));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : t('撤回失败'));
    } finally {
      recallingRef.current = null;
    }
  };

  /** V1.5 · 批次 5：表情插入到光标处（而不是永远追加到末尾） */
  const insertEmoji = (emoji: string) => {
    const el = inputRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = text.slice(0, start) + emoji + text.slice(end);
    setText(next);
    reportTyping(next);
    setShowEmoji(false);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      const pos = start + emoji.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const primary = session?.site.widgetConfig.primaryColor || '#2563eb';
  const productCardSize = session?.site.widgetConfig.productCardSize || 'auto';
  const productCardCustomWidth = session?.site.widgetConfig.productCardWidth;
  const productCardImageRatio = session?.site.widgetConfig.productCardImageRatio || 'auto';
  // 消息列外层限宽 82%，减去气泡左右内边距 28px 与边框 2px；按消息滚动区宽度自适应
  const productCardAutoWidth = `min(calc(82cqw - 30px), ${PRODUCT_CARD_AUTO_MAX_WIDTH}px)`;
  const headerStyle = session?.site.widgetConfig.headerStyle || 'gradient';
  const showHeaderAvatars = session?.site.widgetConfig.showAgentAvatars !== false;
  const showPoweredBy = session?.site.widgetConfig.brandPoweredBy !== false;
  const headerAgents = session?.site.agents ?? [];
  const isOnline = !session?.site.business?.offline;
  const faqs = session?.site.widgetConfig.faqs ?? [];
  const quickQuestions = session?.site.widgetConfig.quickQuestions ?? [];
  const preChatFields = session?.site.widgetConfig.preChatFields ?? [];
  const showPreChat =
    Boolean(session?.site.widgetConfig.requirePreChatForm) &&
    preChatFields.length > 0 &&
    !preChatCompleted &&
    messages.length === 0 &&
    isOnline;

  const submitPreChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || preChatSubmitting) return;
    setError('');
    setPreChatSubmitting(true);
    try {
      const res = await fetch('/api/chat/prechat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Visitor-Token': session.visitor.visitorToken,
        },
        body: JSON.stringify({
          siteKey: session.site.siteKey,
          visitorToken: session.visitor.visitorToken,
          conversationId: session.conversation.id,
          fields: preChatValues,
        }),
      });
      const j = (await res.json()) as { ok: boolean; error?: string };
      if (!j.ok) {
        setError(j.error ? tApi(j.error) : t('提交失败'));
        return;
      }
      setPreChatCompleted(true);
      requestAnimationFrame(() => inputRef.current?.focus());
    } catch {
      setError(t('提交失败'));
    } finally {
      setPreChatSubmitting(false);
    }
  };
  const headerBg =
    headerStyle === 'solid'
      ? { backgroundColor: primary }
      : { background: `linear-gradient(135deg, ${primary} 0%, ${primary}d9 100%)` };

  /** 正在输入的客服名（同一客服只显示一次） */
  const typingNames = Array.from(new Set(Object.values(agentTyping).map((v) => v.name)));
  /** 当前选中的满意度档位文案（CSAT_FACES 是模块级常量，译文在渲染处取） */
  const csatLabel = CSAT_FACES.find((f) => f.score === csatScore)?.label;

  if (error && !session) {
    return (
      <div className="h-screen flex items-center justify-center p-6 bg-slate-50 text-center">
        <div className="bg-white rounded-xl border border-slate-200 p-6 max-w-sm">
          <div className="text-red-600 font-medium mb-2">{t('无法连接到客服')}</div>
          <div className="text-xs text-slate-500">{error}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-white">
      <div
        className="px-4 py-3.5 text-white flex items-center justify-between shrink-0 shadow-sm relative overflow-hidden"
        style={headerBg}
      >
        <div className="flex items-center gap-3 min-w-0">
          {showHeaderAvatars && headerAgents.length > 0 ? (
            <div className="flex items-center -space-x-2 shrink-0" data-testid="header-agent-avatars">
              {headerAgents.slice(0, 3).map((a) => (
                <div key={a.id} className="ring-2 ring-white/80 rounded-full bg-white">
                  <AgentAvatar
                    name={a.displayName}
                    url={a.avatarUrl}
                    show={a.showAvatar !== false}
                    size={resolveAvatarSize(session?.site.widgetConfig.agentAvatarSize, 30)}
                  />
                </div>
              ))}
            </div>
          ) : (
            <div className="p-1 rounded-xl bg-white/15 shrink-0">
              <BrandLogo size={24} className="rounded-lg" />
            </div>
          )}
          <div className="min-w-0">
            <div className="font-semibold text-sm flex items-center gap-1.5 truncate">
              <span className="truncate">{session?.site.widgetConfig.title || t('在线客服')}</span>
              {session?.conversation.ticketNo && (
                <span className="text-[10px] font-medium bg-white/20 backdrop-blur-xs px-1.5 py-0.5 rounded-md shrink-0">
                  #{session.conversation.ticketNo}
                </span>
              )}
            </div>
            <div className="text-[11px] text-white/90 flex items-center gap-1.5 mt-0.5 truncate">
              <span
                className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${
                  isOnline ? 'bg-emerald-300 shadow-[0_0_6px_rgba(110,231,183,0.9)]' : 'bg-slate-300'
                }`}
              />
              <span className="truncate">{session?.site.widgetConfig.subtitle || t('实时在线为您解答')}</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {faqs.length > 0 && (
            <button
              type="button"
              onClick={() => setFaqOpen((v) => !v)}
              className={`text-xs px-2.5 py-1 rounded-lg font-medium inline-flex items-center gap-1 transition-colors ${
                faqOpen ? 'bg-white text-slate-900' : 'bg-white/20 hover:bg-white/30 text-white'
              }`}
              data-testid="chat-faq-toggle"
            >
              <IconHelpCircle size={13} />
              <span>{t('常见问题')}</span>
            </button>
          )}
          {session?.conversation.status === 'resolved' && (
            <button
              onClick={() => void initSession(true)}
              className="text-xs bg-white/20 hover:bg-white/30 px-2.5 py-1 rounded-lg font-medium transition-colors"
            >
              {t('新对话')}
            </button>
          )}
          {isEmbed && (
            <button
              onClick={() => window.parent.postMessage({ source: 'waachat', type: 'close' }, '*')}
              className="w-7 h-7 rounded-full hover:bg-white/20 flex items-center justify-center transition-colors"
              aria-label={t('关闭')}
            >
              <IconClose size={16} />
            </button>
          )}
        </div>
      </div>

      {queue?.queued && session?.conversation.status !== 'resolved' && (
        <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-xs text-amber-900 flex items-center gap-2 shrink-0">
          <span className="inline-block w-2 h-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
          <span>
            {t('正在为您排队，当前第')} <b>{Math.max(1, queue.position)}</b>{' '}
            {t('位{note}，客服接入后会第一时间回复您。', {
              note: queue.waitingCount > 1 ? t('（共 {n} 人在等待）', { n: queue.waitingCount }) : '',
            })}
          </span>
        </div>
      )}

      {/* V1.5 · 批次 7：非营业时间横幅（文案来自站点 widgetConfig.offlineMessage） */}
      {session?.site.business?.offline && (
        <div
          className="px-4 py-2.5 bg-slate-100 border-b border-slate-200 text-xs text-slate-700 shrink-0"
          data-testid="offline-banner"
        >
          <div className="flex items-start gap-2">
            <span className="inline-block w-2 h-2 rounded-full bg-slate-400 mt-1 shrink-0" />
            <div className="flex-1">
              <div>
                {session.site.widgetConfig.offlineMessage ||
                  t('当前非工作时间，请留下您的问题与联系方式，我们会尽快回复。')}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {t('营业时间：')}{session.site.business.summary}
                {session.site.business.nextOpenAt ? ` · ${t('下次在线：')}${session.site.business.nextOpenAt}` : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOfflineOpen(true)}
              className="shrink-0 px-2.5 py-1 rounded-md text-white text-[11px]"
              style={{ backgroundColor: primary }}
              data-testid="open-offline-form"
            >
              {t('留言')}
            </button>
          </div>
        </div>
      )}

      {/* 批次 B：自助 FAQ 抽屉面板 */}
      {faqOpen && faqs.length > 0 && (
        <div
          className="border-b border-slate-200 bg-white max-h-[58%] overflow-y-auto p-3.5 space-y-2 shrink-0 shadow-sm waa-fade-up"
          data-testid="chat-faq-panel"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800">{t('常见问题自助解答')}</span>
            <button
              type="button"
              onClick={() => setFaqOpen(false)}
              className="text-[11px] text-slate-500 hover:text-slate-800"
            >
              {t('返回聊天')}
            </button>
          </div>
          <div className="space-y-1.5">
            {faqs.map((faq) => {
              const expanded = expandedFaqId === faq.id;
              return (
                <div key={faq.id} className="rounded-xl border border-slate-200/90 bg-slate-50/70 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setExpandedFaqId(expanded ? null : faq.id)}
                    className="w-full px-3 py-2 text-left text-xs font-medium text-slate-800 flex items-center justify-between gap-2 hover:bg-slate-100/70"
                  >
                    <span>{faq.question}</span>
                    <IconChevronRight
                      size={14}
                      className={`text-slate-400 shrink-0 transition-transform ${expanded ? 'rotate-90' : ''}`}
                    />
                  </button>
                  {expanded && (
                    <div className="px-3 pb-2.5 pt-0.5 text-xs text-slate-600 whitespace-pre-wrap border-t border-slate-200/60 bg-white">
                      {faq.answer}
                      <div className="mt-2">
                        <button
                          type="button"
                          onClick={() => {
                            setFaqOpen(false);
                            setText(faq.question);
                            requestAnimationFrame(() => inputRef.current?.focus());
                          }}
                          className="text-[11px] font-medium hover:underline"
                          style={{ color: primary }}
                        >
                          {t('仍有疑问？发给在线客服 →')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div
        ref={listRef}
        className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50"
        style={{ containerType: 'inline-size' }}
      >
        {session?.site.widgetConfig.welcomeMessage && (
          <div className="flex justify-start">
            <div className="max-w-[82%] rounded-2xl rounded-tl-sm bg-white border border-slate-200 px-3.5 py-2.5 text-sm text-slate-800 shadow-xs">
              {session.site.widgetConfig.welcomeMessage}
            </div>
          </div>
        )}

        {/* 批次 B：聊前表单（Pre-chat Survey） */}
        {showPreChat && (
          <form
            onSubmit={submitPreChat}
            className="rounded-2xl bg-white border border-slate-200/90 p-4 shadow-sm space-y-3 waa-fade-up"
            data-testid="prechat-form"
          >
            <div className="text-xs font-semibold text-slate-800">
              {session?.site.widgetConfig.preChatTitle || t('开始咨询前，请填写基本信息')}
            </div>
            <div className="space-y-2.5">
              {preChatFields.map((f) => (
                <div key={f.key}>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    {f.label}
                    {f.required && <span className="text-rose-500 ml-0.5">*</span>}
                  </label>
                  {f.type === 'select' ? (
                    <select
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      value={preChatValues[f.key] || ''}
                      onChange={(e) => setPreChatValues((p) => ({ ...p, [f.key]: e.target.value }))}
                      required={f.required}
                      data-testid={`prechat-field-${f.key}`}
                    >
                      <option value="">{t('请选择…')}</option>
                      {(f.options || []).map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={f.type}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      placeholder={f.placeholder || ''}
                      value={preChatValues[f.key] || ''}
                      onChange={(e) => setPreChatValues((p) => ({ ...p, [f.key]: e.target.value }))}
                      required={f.required}
                      data-testid={`prechat-field-${f.key}`}
                    />
                  )}
                </div>
              ))}
            </div>
            <button
              type="submit"
              disabled={preChatSubmitting}
              className="w-full py-2.5 rounded-xl text-white text-xs font-semibold shadow-xs transition-opacity disabled:opacity-50"
              style={{ backgroundColor: primary }}
              data-testid="prechat-submit"
            >
              {preChatSubmitting ? t('提交中…') : t('开始对话')}
            </button>
          </form>
        )}

        {/* 批次 B：快捷提问芯片（首次进入未发消息时展示） */}
        {!showPreChat && messages.length === 0 && quickQuestions.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-0.5 waa-fade-up" data-testid="quick-questions-box">
            {quickQuestions.map((q, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => void sendMessage(q)}
                className="text-xs px-3 py-1.5 rounded-full bg-white border border-slate-200/90 text-slate-700 hover:border-blue-400 hover:text-blue-600 shadow-2xs transition-colors"
                data-testid="quick-question-chip"
              >
                {q}
              </button>
            ))}
          </div>
        )}

        {greeting && (
          <div className="flex flex-col items-start">
            <div className="text-[11px] text-slate-400 mb-1 px-1">
              {greeting.agentName} · {t('自动问候')}
            </div>
            <div className="max-w-[82%] rounded-2xl rounded-tl-sm bg-white border border-slate-200 px-3.5 py-2.5 text-sm text-slate-800 shadow-xs whitespace-pre-wrap break-words">
              {greeting.message}
            </div>
          </div>
        )}

        {offlineTicketNo && (
          <div
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900"
            data-testid="offline-ticket"
          >
            {t('留言已收到，工单号')} <b>#{offlineTicketNo}</b>{t('。我们会在上班后尽快联系您。')}
          </div>
        )}

        {messages.map((m) => {
          const isVisitor = m.senderType === 'visitor';
          // V1.5 · 批次 3：系统消息（分配 / 转接 / 排队提示）居中灰字，不占用气泡
          if (m.senderType === 'system') {
            return (
              <div key={m.id} className="flex justify-center">
                <div className="max-w-[86%] text-[11px] text-slate-500 bg-slate-200/60 rounded-full px-3 py-1 text-center">
                  {m.content}
                </div>
              </div>
            );
          }

          // V1.5 · 批次 5：已撤回的消息只留一行灰字（服务端已清空原文与附件）
          if (m.recalledAt) {
            const mine = isVisitor && String(m.senderId ?? '') === String(session?.visitor.id ?? '');
            return (
              <div key={m.id} className="flex justify-center">
                <div className="text-[11px] text-slate-400 italic px-3 py-1" data-testid="recalled-message">
                  {mine
                    ? t('你撤回了一条消息')
                    : t('{name} 撤回了一条消息', { name: m.senderName })}
                </div>
              </div>
            );
          }

          // 只有「我自己从网页端发出、且还没撤回」的消息才允许撤回（服务端还会再校验 2 分钟窗口）
          const canRecall =
            isVisitor &&
            !m.recalledAt &&
            m.source === 'web' &&
            String(m.senderId ?? '') === String(session?.visitor.id ?? '');

          const isBot = m.senderType === 'bot';
          return (
            <div
              key={m.id}
              // 头像与「昵称 · 时间」同一行（顶部对齐），不再贴到气泡底部
              className={`group flex items-start gap-1.5 ${isVisitor ? 'flex-row-reverse' : ''}`}
            >
              {!isVisitor && (
                <AgentAvatar
                  name={m.senderName}
                  url={isBot ? resolveBotAvatarUrl(session?.site.widgetConfig.botAvatarUrl) : m.senderAvatarUrl}
                  show={isBot || m.senderShowAvatar !== false}
                  size={
                    isBot
                      ? resolveAvatarSize(session?.site.widgetConfig.botAvatarSize, 26)
                      : resolveAvatarSize(session?.site.widgetConfig.agentAvatarSize, 26)
                  }
                />
              )}
              <div className={`flex flex-col min-w-0 max-w-[82%] ${isVisitor ? 'items-end' : 'items-start'}`}>
              <div className="text-[11px] text-slate-400 mb-1 px-1 flex items-center gap-1">
                <span>
                  {isVisitor ? t('我') : m.senderName}
                  {isBot && (
                    <span className="ml-1 px-1 py-[1px] rounded bg-blue-50 text-blue-600 text-[10px] align-middle">
                      {t('机器人')}
                    </span>
                  )}{' '}
                  · {m.createdAt.slice(11, 16)}
                </span>
                {m.editedAt && <span className="text-slate-400">{t('（已编辑）')}</span>}
                {canRecall && (
                  <button
                    type="button"
                    aria-label={t('撤回消息')}
                    onClick={() => void recallMessage(m.id)}
                    className="opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity text-[11px] text-slate-400 hover:text-slate-600 underline"
                  >
                    {t('撤回')}
                  </button>
                )}
              </div>
              {/* ⚠️ 气泡本身不要再写 max-w-[82%]：外层列宽是「内容决定」的，再套一层百分比会把
                  窄气泡按 82% 二次压缩（例：「没看到啊」4 个字会被压成 2 行）。外层限宽即可。 */}
              <div
                className={`max-w-full rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap break-words ${
                  isVisitor
                    ? 'text-white rounded-tr-sm'
                    : 'bg-white border border-slate-200 text-slate-800 rounded-tl-sm shadow-xs'
                }`}
                style={isVisitor ? { backgroundColor: primary } : undefined}
              >
                {m.content && <div>{m.content}</div>}
                {m.attachments?.map((att, idx) => (
                  <div key={idx} className="mt-1.5">
                    {att.handoff ? (
                      session?.conversation.status === 'bot' ? (
                        <button
                          type="button"
                          onClick={() => void handoffToHuman()}
                          disabled={handoffLoading}
                          className="mt-0.5 inline-flex items-center text-xs font-medium underline underline-offset-2 disabled:opacity-50"
                          style={{ color: primary }}
                          data-testid="bot-handoff-link"
                        >
                          {t('转人工客服')}
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">{t('转人工客服')}</span>
                      )
                    ) : att.productCard ? (
                      <ProductCardView
                        card={att.productCard}
                        primaryColor={primary}
                        size={productCardSize}
                        customWidth={productCardCustomWidth}
                        autoWidth={productCardAutoWidth}
                        defaultImageRatio={productCardImageRatio}
                      />
                    ) : att.quickReplies && att.quickReplies.length > 0 ? (
                      <QuickRepliesView
                        options={att.quickReplies}
                        primaryColor={primary}
                        onPick={(opt) => void sendMessage(opt)}
                      />
                    ) : att.mime.startsWith('image/') ? (
                      <a href={withBase(att.url)} target="_blank" rel="noreferrer">
                        <img src={withBase(att.url)} alt={att.name} className="max-w-[220px] rounded-lg border border-black/10" />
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
            </div>
          );
        })}
      </div>

      {error && <div className="px-3 py-1.5 text-xs text-red-600 bg-red-50 border-t border-red-100">{error}</div>}

      {/* V1.5 · 批次 5：客服「正在输入」提示（放在输入框上方，不占消息流） */}
      {typingNames.length > 0 && (
        <div
          className="px-4 py-1.5 text-[11px] text-slate-500 bg-white border-t border-slate-100 flex items-center gap-2"
          aria-live="polite"
        >
          <span className="inline-flex items-center gap-0.5 text-slate-400">
            <span className="waa-typing-dot" />
            <span className="waa-typing-dot" />
            <span className="waa-typing-dot" />
          </span>
          <span>{t('{names} 正在输入…', { names: typingNames.join(locale === 'en' ? ', ' : '、') })}</span>
        </div>
      )}

      {!showPreChat &&
        session &&
        session.conversation.status !== 'bot' &&
        session.conversation.status !== 'resolved' &&
        session.site.widgetConfig.botEnabled !== false && (
          <div
            className="px-3 py-2 border-t border-slate-200/80 bg-slate-50 flex items-center justify-between gap-2 shrink-0"
            data-testid="human-mode-bar"
          >
            <span className="text-[11px] text-slate-600 truncate">
              {session.conversation.status === 'offline'
                ? t('已转人工留言')
                : queue?.queued
                  ? t('正在等待人工客服接入')
                  : t('人工客服正在接待')}
            </span>
            <button
              type="button"
              onClick={() => void resumeBot()}
              disabled={resumingBot}
              className="shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-medium border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-50 transition-colors"
              data-testid="resume-bot"
            >
              {resumingBot ? t('切换中…') : t('结束人工客服')}
            </button>
          </div>
        )}

      {!showPreChat && (
      <div className="px-3 pt-2.5 pb-2 border-t border-slate-200/80 bg-white shrink-0 relative">
        {showEmoji && (
          <div className="absolute bottom-full left-3 mb-2 z-20 waa-fade-up">
            <EmojiPicker onPick={insertEmoji} />
          </div>
        )}
        <div className="flex items-end gap-1.5 rounded-2xl border border-slate-200/90 bg-slate-50/70 focus-within:bg-white focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-500/15 transition-all p-1.5">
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
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="p-2 rounded-xl text-slate-500 hover:text-slate-700 hover:bg-slate-200/60 transition-colors shrink-0"
            title={t('发送图片/文件')}
            aria-label={t('发送图片/文件')}
          >
            {uploading ? <span className="text-xs px-0.5">…</span> : <IconPaperclip size={17} />}
          </button>
          <button
            type="button"
            aria-label={t('表情')}
            aria-expanded={showEmoji}
            onClick={() => setShowEmoji((v) => !v)}
            className={`p-2 rounded-xl transition-colors shrink-0 ${
              showEmoji
                ? 'bg-slate-200 text-slate-800'
                : 'text-slate-500 hover:text-slate-700 hover:bg-slate-200/60'
            }`}
            title={t('插入表情')}
          >
            <IconSmile size={17} />
          </button>
          <textarea
            ref={inputRef}
            rows={1}
            className="flex-1 resize-none bg-transparent px-1.5 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none max-h-24"
            placeholder={t('输入消息…')}
            title={t('Enter 发送，Shift+Enter 换行，支持粘贴截图')}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              reportTyping(e.target.value);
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
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage(text);
              }
            }}
          />
          <button
            type="button"
            disabled={sending || !text.trim()}
            onClick={() => void sendMessage(text)}
            className="h-9 px-3.5 rounded-xl text-white text-xs font-medium shrink-0 inline-flex items-center gap-1.5 shadow-xs transition-all hover:opacity-95 active:scale-95 disabled:opacity-40"
            style={{ backgroundColor: primary }}
          >
            <IconSend size={14} />
            <span>{t('发送')}</span>
          </button>
        </div>
        {showPoweredBy && (
          <div className="text-center text-[10px] text-slate-400 mt-1.5 select-none">
            Powered by <span className="font-medium text-slate-500">WaaChat</span>
          </div>
        )}
      </div>
      )}

      {/* V1.5 · 批次 7：离线留言表单弹窗 */}
      {offlineOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t('离线留言')}
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <div className="text-sm font-semibold text-slate-800">{t('给我们留言')}</div>
            <div className="text-xs text-slate-500 mt-1">
              {t('当前不在营业时间，留下问题与联系方式，客服上线后会第一时间联系您。')}
            </div>
            <div className="mt-3 space-y-2">
              <textarea
                rows={3}
                maxLength={2000}
                placeholder={t('请描述您的问题…')}
                value={offlineForm.content}
                onChange={(e) => setOfflineForm((p) => ({ ...p, content: e.target.value }))}
                className="w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                data-testid="offline-content"
              />
              <input
                type="text"
                maxLength={80}
                placeholder={t('您的称呼（选填）')}
                value={offlineForm.name}
                onChange={(e) => setOfflineForm((p) => ({ ...p, name: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                data-testid="offline-name"
              />
              <input
                type="tel"
                maxLength={48}
                placeholder={t('手机号（手机号 / 邮箱二选一）')}
                value={offlineForm.phone}
                onChange={(e) => setOfflineForm((p) => ({ ...p, phone: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                data-testid="offline-phone"
              />
              <input
                type="email"
                maxLength={128}
                placeholder={t('邮箱（手机号 / 邮箱二选一）')}
                value={offlineForm.email}
                onChange={(e) => setOfflineForm((p) => ({ ...p, email: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                data-testid="offline-email"
              />
            </div>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setOfflineOpen(false)}
                className="flex-1 py-2 text-xs text-slate-600 rounded-lg hover:bg-slate-100"
              >
                {t('取消')}
              </button>
              <button
                type="button"
                disabled={offlineSubmitting}
                onClick={() => void submitOffline()}
                className="flex-1 py-2 text-xs text-white rounded-lg disabled:opacity-50"
                style={{ backgroundColor: primary }}
                data-testid="offline-submit"
              >
                {offlineSubmitting ? t('提交中…') : t('提交留言')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* V1.5 · 批次 5：满意度评价弹窗（会话结束后弹出，可跳过；提交后显示感谢） */}
      {csatOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t('满意度评价')}
        >
          <div className="w-full max-w-xs rounded-2xl bg-white p-5 shadow-xl">
            {csatDone ? (
              <div className="py-4 text-center">
                <div className="text-3xl mb-2">🎉</div>
                <div className="text-sm font-medium text-slate-800">{t('感谢您的评价')}</div>
                <div className="text-xs text-slate-500 mt-1">{t('我们会继续改进服务')}</div>
              </div>
            ) : (
              <>
                <div className="text-sm font-semibold text-slate-800 text-center">{t('本次会话已结束')}</div>
                <div className="text-xs text-slate-500 text-center mt-1">{t('请为客服的服务打个分')}</div>
                <div className="flex justify-center gap-2 my-4">
                  {CSAT_FACES.map((f) => (
                    <button
                      key={f.score}
                      type="button"
                      aria-label={t('评分 {n} 分', { n: f.score })}
                      aria-pressed={csatScore === f.score}
                      onClick={() => setCsatScore(f.score)}
                      className={`w-11 h-11 rounded-full text-2xl flex items-center justify-center transition-transform ${
                        csatScore === f.score
                          ? 'scale-110 bg-amber-50 ring-2 ring-amber-400'
                          : 'bg-slate-50 hover:bg-slate-100 opacity-70'
                      }`}
                    >
                      {f.emoji}
                    </button>
                  ))}
                </div>
                <div className="text-center text-xs text-amber-600 mb-3">
                  {csatLabel ? t(csatLabel) : ''}
                </div>
                <textarea
                  rows={2}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder={t('可选：留下您的建议…')}
                  value={csatComment}
                  onChange={(e) => setCsatComment(e.target.value)}
                />
                <div className="flex items-center gap-2 mt-3">
                  <button
                    type="button"
                    onClick={() => {
                      setCsatSkipped(true);
                      setCsatOpen(false);
                    }}
                    className="flex-1 py-2 text-xs text-slate-500 rounded-lg hover:bg-slate-100"
                  >
                    {t('跳过')}
                  </button>
                  <button
                    type="button"
                    disabled={csatSubmitting}
                    onClick={() => void submitCsat()}
                    className="flex-1 py-2 text-xs text-white rounded-lg disabled:opacity-50"
                    style={{ backgroundColor: primary }}
                  >
                    {csatSubmitting ? t('提交中…') : t('提交评价')}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function ChatPage() {
  const { t } = useI18n();
  return (
    <Suspense fallback={<div className="h-screen flex items-center justify-center text-sm text-slate-400">{t('加载中…')}</div>}>
      <ChatInner />
    </Suspense>
  );
}
